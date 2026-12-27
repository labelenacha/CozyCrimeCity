//! Jugadores simulados para medir el servidor: `cargo run --release --example load -- 32 15` (cantidad, segundos).
use futures_util::{SinkExt, StreamExt};
use std::time::{Duration, Instant};
use tokio_tungstenite::{connect_async, tungstenite::Message};

/// Espacios entre fotos (ms) y bytes recibidos.
async fn bot(n: usize, seconds: u64) -> (Vec<f64>, usize) {
    let url = std::env::var("CCC_URL").unwrap_or_else(|_| "ws://127.0.0.1:8787".into());
    let (ws, _) = connect_async(url).await.expect("servidor encendido");
    let (mut tx, mut rx) = ws.split();
    tx.send(Message::text(format!(
        r#"{{"t":"join","name":"bot {n}","character":"cat"}}"#
    )))
    .await
    .unwrap();
    let (mut me, mut epoch, mut home) = (0, 0, [0.0; 3]);
    let (mut gaps, mut bytes, mut last) = (vec![], 0, None::<Instant>);
    let mut clock = tokio::time::interval(Duration::from_millis(50));
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(seconds) {
        tokio::select! {
            _ = clock.tick() => {
                let a = start.elapsed().as_secs_f64() * 2.0 + n as f64;
                let (x, z) = (home[0] + a.cos(), home[2] + a.sin());
                tx.feed(Message::text(format!(r#"{{"t":"state","e":{epoch},"p":[{x:.3},0,{z:.3},{a:.3}],"a":1,"w":"pistol"}}"#))).await.unwrap();
                tx.feed(Message::text(format!(r#"{{"t":"shoot","w":"pistol","dx":{},"dz":{},"range":15}}"#, a.sin(), a.cos()))).await.unwrap();
                tx.flush().await.unwrap();
            }
            m = rx.next() => {
                let Message::Text(m) = m.expect("sigue conectado").unwrap() else { continue };
                bytes += m.len();
                if m.starts_with(r#"{"t":"snap""#) {
                    let now = Instant::now();
                    if let Some(l) = last.replace(now) { gaps.push((now - l).as_secs_f64() * 1000.0); }
                    continue;
                }
                let v: serde_json::Value = serde_json::from_str(&m).unwrap();
                match v["t"].as_str() {
                    Some("welcome") => me = v["id"].as_u64().unwrap(),
                    Some("refused") => panic!("rechazado: {}", v["reason"]),
                    Some(t @ ("spawn" | "fix")) if t == "fix" || v["id"] == me => {
                        epoch = v["e"].as_u64().unwrap();
                        home = [0, 1, 2].map(|i| v["p"][i].as_f64().unwrap());
                    }
                    _ => {}
                }
            }
        }
    }
    (gaps, bytes)
}

#[tokio::main]
async fn main() {
    let mut args = std::env::args()
        .skip(1)
        .map(|a| a.parse::<u64>().expect("número"));
    let (n, seconds) = (
        args.next().unwrap_or(32) as usize,
        args.next().unwrap_or(15),
    );
    let bots: Vec<_> = (0..n).map(|i| tokio::spawn(bot(i, seconds))).collect();
    let (mut gaps, mut bytes) = (vec![], 0);
    for b in bots {
        let (g, n) = b.await.expect("el bot terminó bien");
        gaps.extend(g);
        bytes += n;
    }
    gaps.sort_by(f64::total_cmp);
    let p = |q: f64| gaps[((gaps.len() - 1) as f64 * q) as usize];
    println!(
        "{n} jugadores, {seconds} s: foto cada {:.1} ms (p99 {:.1}, máx {:.1}); {:.0} KB/s por jugador",
        p(0.5),
        p(0.99),
        p(1.0),
        bytes as f64 / 1024.0 / seconds as f64 / n as f64
    );
}
