//! Servidor único de CozyCrimeCity: una sola tarea lleva el juego y cada conexión le manda mensajes por un canal.
mod game;
mod world;

use futures_util::{SinkExt, StreamExt};
use game::{ClientMsg, Game, Id, ServerMsg, To};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{Semaphore, mpsc, oneshot},
    time::{Instant, MissedTickBehavior, interval, timeout},
};
use tokio_tungstenite::{
    accept_async_with_config,
    tungstenite::{Message, Utf8Bytes, protocol::WebSocketConfig},
};

const TICK: Duration = Duration::from_millis(50);
const MAX_CONNECTIONS: usize = 128;
/// Mensajes sin enviar que se le guardan a un jugador; si no da abasto, se lo desconecta.
const OUTBOX: usize = 512;
/// Un cliente normal manda unos 40 mensajes por segundo.
const MAX_MESSAGES_PER_SECOND: u32 = 200;
const MAX_MESSAGE_BYTES: usize = 16 * 1024;
const PING_EVERY: Duration = Duration::from_secs(10);
const SILENCE: Duration = Duration::from_secs(30);

type Outbox = mpsc::Sender<Utf8Bytes>;

enum Cmd {
    Join {
        name: String,
        character: String,
        outbox: Outbox,
        reply: oneshot::Sender<Result<Id, &'static str>>,
    },
    Msg(Id, ClientMsg),
    Leave(Id),
}

fn encode(m: &ServerMsg) -> Utf8Bytes {
    serde_json::to_string(m)
        .expect("mensaje serializable")
        .into()
}

async fn run_game(mut rx: mpsc::Receiver<Cmd>) {
    let mut game = Game::new(world::World::load());
    let mut clients: HashMap<Id, Outbox> = HashMap::new();
    let mut clock = interval(TICK);
    clock.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut last = Instant::now();
    loop {
        tokio::select! {
            _ = clock.tick() => {
                let now = Instant::now();
                // Tope por si el proceso estuvo detenido: nadie debe saltar segundos de golpe.
                game.tick((now - last).as_secs_f32().min(0.25));
                last = now;
            }
            cmd = rx.recv() => match cmd {
                None => return,
                Some(Cmd::Join { name, character, outbox, reply }) => {
                    let joined = game.join(&name, &character);
                    if let Ok(id) = joined {
                        clients.insert(id, outbox);
                        println!("entró {id} ({} en línea)", clients.len());
                    }
                    let _ = reply.send(joined);
                }
                Some(Cmd::Msg(id, m)) => game.handle(id, m),
                Some(Cmd::Leave(id)) => {
                    game.leave(id);
                    if clients.remove(&id).is_some() {
                        println!("salió {id} ({} en línea)", clients.len());
                    }
                }
            },
        }
        let mut lost = Vec::new();
        while !game.out.is_empty() {
            for (to, m) in std::mem::take(&mut game.out) {
                let text = encode(&m);
                let targets = clients.iter().filter(|&(&id, _)| match to {
                    To::All => true,
                    To::One(o) => id == o,
                    To::Except(o) => id != o,
                });
                lost.extend(
                    targets
                        .filter(|(_, c)| c.try_send(text.clone()).is_err())
                        .map(|(&id, _)| id),
                );
            }
            // Quien no da abasto sale del juego ya; al soltar su canal, la conexión se cierra sola.
            for id in lost.drain(..) {
                clients.remove(&id);
                game.leave(id);
            }
        }
    }
}

async fn serve(stream: TcpStream, game: mpsc::Sender<Cmd>) -> Option<()> {
    stream.set_nodelay(true).ok()?;
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_MESSAGE_BYTES))
        .max_frame_size(Some(MAX_MESSAGE_BYTES));
    let ws = timeout(
        Duration::from_secs(5),
        accept_async_with_config(stream, Some(config)),
    )
    .await
    .ok()?
    .ok()?;
    let (mut tx, mut rx) = ws.split();
    let Message::Text(first) = timeout(Duration::from_secs(10), rx.next())
        .await
        .ok()??
        .ok()?
    else {
        return None;
    };
    let Ok(ClientMsg::Join { name, character }) = serde_json::from_str(&first) else {
        return None;
    };
    let (outbox, mut inbox) = mpsc::channel(OUTBOX);
    let (reply, joined) = oneshot::channel();
    game.send(Cmd::Join {
        name,
        character,
        outbox,
        reply,
    })
    .await
    .ok()?;
    let id = match joined.await.ok()? {
        Ok(id) => id,
        Err(reason) => {
            tx.send(Message::Text(encode(&ServerMsg::Refused { reason })))
                .await
                .ok()?;
            return tx.close().await.ok();
        }
    };

    let write = async {
        let mut ping = interval(PING_EVERY);
        loop {
            let sent = tokio::select! {
                m = inbox.recv() => {
                    let Some(m) = m else { break };
                    if tx.feed(Message::Text(m)).await.is_err() { break }
                    // Lo que ya esté esperando sale en el mismo envío.
                    let mut ok = true;
                    while let Ok(m) = inbox.try_recv() {
                        ok = tx.feed(Message::Text(m)).await.is_ok();
                        if !ok { break }
                    }
                    ok && matches!(timeout(SILENCE, tx.flush()).await, Ok(Ok(())))
                }
                _ = ping.tick() => tx.send(Message::Ping(Default::default())).await.is_ok(),
            };
            if !sent {
                break;
            }
        }
    };
    let read = async {
        let (mut second, mut count) = (Instant::now(), 0);
        while let Ok(Some(Ok(m))) = timeout(SILENCE, rx.next()).await {
            if second.elapsed() >= Duration::from_secs(1) {
                (second, count) = (Instant::now(), 0);
            }
            count += 1;
            if count > MAX_MESSAGES_PER_SECOND {
                break;
            }
            let Message::Text(text) = m else { continue };
            let Ok(msg) = serde_json::from_str(&text) else {
                break;
            };
            if game.send(Cmd::Msg(id, msg)).await.is_err() {
                break;
            }
        }
    };
    tokio::select! { _ = write => {}, _ = read => {} }
    game.send(Cmd::Leave(id)).await.ok()
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let addr = std::env::var("CCC_ADDR").unwrap_or_else(|_| "0.0.0.0:8787".into());
    let listener = TcpListener::bind(&addr).await?;
    println!("CozyCrimeCity escuchando en ws://{addr}");
    let (tx, rx) = mpsc::channel(1024);
    let game = tokio::spawn(run_game(rx));
    let slots = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let accept = async {
        loop {
            let slot = slots
                .clone()
                .acquire_owned()
                .await
                .expect("semáforo abierto");
            match listener.accept().await {
                Ok((stream, _)) => {
                    let tx = tx.clone();
                    tokio::spawn(async move {
                        serve(stream, tx).await;
                        drop(slot);
                    });
                }
                Err(e) => {
                    eprintln!("no se pudo aceptar una conexión: {e}");
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
            }
        }
    };
    // Si el juego falla, el proceso termina para que quien lo aloje lo reinicie; no queda aceptando conexiones muertas.
    tokio::select! {
        r = game => Err(std::io::Error::other(format!("el juego se detuvo: {r:?}"))),
        () = accept => unreachable!(),
    }
}
