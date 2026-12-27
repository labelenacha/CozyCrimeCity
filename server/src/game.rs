//! Reglas del mundo compartido, sin red: recibe mensajes, avanza el tiempo y deja respuestas en `out`.
use crate::world::{Kind, PickupSpot, Rules, V3, Weapon, World, slabs};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::hash::{BuildHasher, Hasher, RandomState};

pub type Id = u32;

/// Salida de la bala respecto de los pies y del centro del gato (m), igual que en `city-life.ts`.
const MUZZLE_HEIGHT: f32 = 0.62;
const MUZZLE_FORWARD: f32 = 0.56;
const BODY_RADIUS: f32 = 0.35;
/// Velocidad media máxima aceptada a pie y en auto (m/s). Deja margen para retrocesos, empujones y choques.
const FOOT_SPEED: f32 = 14.0;
const CAR_SPEED: f32 = 36.0;
/// Metros de sobra que se toleran por la red.
const SLACK: f32 = 3.0;
const STEAL_REACH: f32 = 4.0;
/// Un peatón nuevo aparece al menos a esta distancia de los jugadores (m), si se puede.
const NPC_SPAWN_GAP: f32 = 20.0;
/// Índices de `ANIMS` en `protocol.ts`.
const IDLE: u8 = 0;
const WALK: u8 = 1;
const RUN: u8 = 2;

/// Zonas del cuerpo: posición en `ZONES` de `protocol.ts` y bit en `Player::lost`.
const TORSO: usize = 0;
const ARM_R: usize = 2;
const LEG_L: usize = 3;
const LEG_R: usize = 4;
const SKULL: usize = 5;
/// Todo menos el torso.
const ALL_PARTS: u8 = 0b11_1110;

/// Pose de un auto: posición, cuaternión, velocidad y volante.
pub type Pose = [f32; 9];

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Impact {
    damage: f32,
    lx: f32,
    ly: f32,
    lz: f32,
    nx: f32,
    ny: f32,
    nz: f32,
    radius: f32,
    depth: f32,
    #[serde(default)]
    explosive: bool,
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum ClientMsg {
    Join {
        name: String,
        character: String,
    },
    /// `p` = posición de los pies y rumbo; `cars` = autos que simula este cliente y se movieron.
    State {
        e: u32,
        p: [f32; 4],
        a: u8,
        w: Weapon,
        #[serde(default)]
        cars: Vec<(usize, Pose)>,
    },
    Shoot {
        w: Weapon,
        dx: f32,
        dz: f32,
        range: f32,
    },
    Punch {
        heavy: bool,
        f: f32,
    },
    /// Sin conductor, sube al volante; si ya lo tiene, va de pasajero o, con `steal`, lo baja y maneja.
    Enter {
        car: usize,
        #[serde(default)]
        steal: bool,
    },
    Exit,
    Claim {
        car: usize,
    },
    Impact {
        car: usize,
        hit: Impact,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum How {
    Pistol,
    Ak47,
    Bazooka,
    Molotov,
    Katana,
    Punch,
    Bonk,
    Car,
    Boom,
    Water,
}

impl From<Weapon> for How {
    fn from(w: Weapon) -> Self {
        match w {
            Weapon::Pistol => How::Pistol,
            Weapon::Ak47 => How::Ak47,
            Weapon::Bazooka => How::Bazooka,
            Weapon::Molotov => How::Molotov,
            Weapon::Katana => How::Katana,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct PlayerInfo {
    id: Id,
    name: String,
    character: String,
    npc: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct CarInfo {
    pose: Pose,
    driver: Option<Id>,
    passengers: Vec<Id>,
    sim: Option<Id>,
    hp: f32,
    exploded: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum ServerMsg {
    Welcome {
        id: Id,
        players: Vec<PlayerInfo>,
        cars: Vec<CarInfo>,
        pickups: Vec<bool>,
        katana: usize,
        fires: Vec<[f32; 3]>,
    },
    Refused {
        reason: &'static str,
    },
    Join(PlayerInfo),
    Leave {
        id: Id,
    },
    /// Aparece en un punto con vida y arsenal nuevos.
    Spawn {
        id: Id,
        e: u32,
        p: V3,
    },
    /// Corrige una posición imposible.
    Fix {
        e: u32,
        p: V3,
    },
    Fixcar {
        car: usize,
        pose: Pose,
    },
    Snap {
        ts: f64,
        p: Vec<PlayerSnap>,
        c: Vec<(usize, Pose)>,
    },
    Shot {
        id: Id,
        w: Weapon,
        p: V3,
        dx: f32,
        dz: f32,
        range: f32,
    },
    Swing {
        id: Id,
        w: Option<Weapon>,
    },
    /// `lost`: todas las partes que ya perdió.
    Hurt {
        id: Id,
        by: Option<Id>,
        how: How,
        dx: f32,
        dz: f32,
        lost: u8,
    },
    Died {
        id: Id,
        by: Option<Id>,
        how: How,
        dx: f32,
        dz: f32,
        lost: u8,
    },
    Fire {
        x: f32,
        z: f32,
    },
    /// `id` tomó la cajita, o `None` si volvió a aparecer.
    Pickup {
        i: usize,
        id: Option<Id>,
    },
    Car {
        car: usize,
        driver: Option<Id>,
        passengers: Vec<Id>,
        sim: Option<Id>,
    },
    Hit {
        car: usize,
        hit: Impact,
    },
    Boom {
        car: usize,
    },
    Reset {
        car: usize,
        pose: Pose,
    },
}

/// id, x, y, z, rumbo, animación, arma, vida, auto en el que va, en llamas, partes perdidas.
pub type PlayerSnap = (
    Id,
    f32,
    f32,
    f32,
    f32,
    u8,
    Weapon,
    u32,
    Option<usize>,
    bool,
    u8,
);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum To {
    All,
    One(Id),
    Except(Id),
}

/// Paseo de un peatón entre dos puntos de los senderos.
struct Walk {
    from: usize,
    to: usize,
    wait_until: f64,
    flee_until: f64,
    danger: [f32; 2],
}

/// Un jugador o, si tiene `npc`, un peatón que mueve el servidor.
struct Player {
    info: PlayerInfo,
    npc: Option<Walk>,
    epoch: u32,
    pos: V3,
    facing: f32,
    anim: u8,
    weapon: Weapon,
    /// Balas totales (cargador + reserva) de cada arma que tiene.
    ammo: BTreeMap<Weapon, u32>,
    hp: f32,
    /// Balazos y tajos recibidos, y partes perdidas (un bit por zona).
    hits: u32,
    lost: u8,
    /// Cuándo reaparece, si está caído.
    respawn_at: f64,
    /// Hasta cuándo arde y quién lo quemó.
    burn_until: f64,
    burned_by: Option<Id>,
    next_shot: f64,
    next_punch: f64,
    run_over_until: f64,
    budget: Budget,
}

impl Player {
    fn new(info: PlayerInfo, npc: Option<Walk>, now: f64) -> Self {
        Player {
            info,
            npc,
            epoch: 0,
            pos: [0.0; 3],
            facing: 0.0,
            anim: IDLE,
            weapon: Weapon::Pistol,
            ammo: BTreeMap::new(),
            hp: 0.0,
            hits: 0,
            lost: 0,
            respawn_at: 0.0,
            burn_until: 0.0,
            burned_by: None,
            next_shot: 0.0,
            next_punch: 0.0,
            run_over_until: 0.0,
            budget: Budget::new(now),
        }
    }
    fn alive(&self) -> bool {
        self.hp > 0.0
    }

    /// Como `tearBody` en `pedestrians.ts`: el primer balazo solo marca; explosivos y katana siempre arrancan algo.
    fn tear(&mut self, how: How, r: &Rules) {
        let (parts, severs) = match how {
            How::Bazooka => (r.explosive_parts, true),
            How::Katana => (1, true),
            How::Pistol | How::Ak47 => (1, false),
            _ => return,
        };
        self.hits += 1;
        for _ in 0..parts {
            let zone = self.pick_zone(severs, r);
            if zone != TORSO && (severs || self.hits >= r.tear_hits) {
                self.lost |= 1 << zone;
            }
        }
    }

    /// Zona alcanzada al azar; `TORSO` si no queda nada que arrancar.
    fn pick_zone(&self, limbs_only: bool, r: &Rules) -> usize {
        let legs = 1 << LEG_L | 1 << LEG_R;
        let mut weights = r.zone_weight;
        for (z, w) in weights.iter_mut().enumerate() {
            // Vivo conserva el cráneo, una pierna y el brazo del arma: tiene que poder seguir jugando.
            let kept = self.alive()
                && (z == SKULL || z == ARM_R || (legs & 1 << z != 0 && self.lost & legs != 0));
            if self.lost & 1 << z != 0 || kept || (z == TORSO && limbs_only) {
                *w = 0.0;
            }
        }
        let mut at = random(10_000) as f32 / 10_000.0 * weights.iter().sum::<f32>();
        for (z, w) in weights.into_iter().enumerate() {
            if at < w {
                return z;
            }
            at -= w;
        }
        TORSO
    }
}

/// Metros que se puede mover todavía: se recargan con el tiempo, así un corte breve de red no se castiga.
#[derive(Clone, Copy)]
struct Budget {
    left: f32,
    at: f64,
}

impl Budget {
    fn new(now: f64) -> Self {
        Budget {
            left: SLACK,
            at: now,
        }
    }
    fn spend(&mut self, dist: f32, speed: f32, now: f64) -> bool {
        self.left = (self.left + (now - self.at) as f32 * speed).min(speed + SLACK);
        self.at = now;
        let ok = dist <= self.left;
        if ok {
            self.left -= dist;
        }
        ok
    }
}

struct Car {
    pose: Pose,
    driver: Option<Id>,
    passengers: Vec<Id>,
    /// El cliente que calcula su física.
    sim: Option<Id>,
    moved_at: f64,
    dirty: bool,
    hp: f32,
    /// Cuándo explota, si arde.
    burns_until: Option<f64>,
    exploded: bool,
    respawn_at: f64,
    last_hit_by: Option<Id>,
    budget: Budget,
}

impl Car {
    fn occupants(&self) -> impl Iterator<Item = Id> + '_ {
        self.driver
            .into_iter()
            .chain(self.passengers.iter().copied())
    }
    fn remove(&mut self, id: Id) {
        self.driver = self.driver.filter(|&d| d != id);
        self.passengers.retain(|&p| p != id);
    }
    fn yaw(&self) -> f32 {
        let [_, _, _, x, y, z, w, ..] = self.pose;
        (2.0 * (w * y + x * z)).atan2(1.0 - 2.0 * (y * y + z * z))
    }
    fn speed(&self) -> f32 {
        self.pose[7].abs()
    }
    /// Punto del mundo en el marco del auto: (adelante, derecha).
    fn local(&self, x: f32, z: f32) -> (f32, f32) {
        self.local_dir(x - self.pose[0], z - self.pose[2])
    }
    fn local_dir(&self, dx: f32, dz: f32) -> (f32, f32) {
        let (s, c) = self.yaw().sin_cos();
        (dx * s + dz * c, dx * c - dz * s)
    }
}

struct Shot {
    by: Id,
    weapon: Weapon,
    pos: V3,
    dx: f32,
    dz: f32,
    left: f32,
}

struct Fire {
    x: f32,
    z: f32,
    until: f64,
    by: Id,
}

pub struct Game {
    world: World,
    pub now: f64,
    next_id: Id,
    players: BTreeMap<Id, Player>,
    cars: Vec<Car>,
    pickups: Vec<PickupSpot>,
    /// Cuándo vuelve cada cajita tomada.
    taken: Vec<Option<f64>>,
    katana: usize,
    shots: Vec<Shot>,
    fires: Vec<Fire>,
    pub out: Vec<(To, ServerMsg)>,
}

fn random(n: usize) -> usize {
    (RandomState::new().build_hasher().finish() % n as u64) as usize
}

fn dist(ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    (ax - bx).hypot(az - bz)
}

/// Dirección horizontal unitaria de a → b; si coinciden, +X.
fn dir(ax: f32, az: f32, bx: f32, bz: f32) -> (f32, f32) {
    let d = dist(ax, az, bx, bz);
    if d > 1e-3 {
        ((bx - ax) / d, (bz - az) / d)
    } else {
        (1.0, 0.0)
    }
}

/// ¿Está (dx, dz) dentro del arco al frente? Pegado al cuerpo siempre cuenta.
fn in_arc(dx: f32, dz: f32, facing: f32, reach: f32, arc_deg: f32) -> bool {
    let d = dx.hypot(dz);
    let (s, c) = facing.sin_cos();
    d <= reach && (d <= 0.25 || (dx * s + dz * c) / d >= (arc_deg.to_radians() / 2.0).cos())
}

fn round(v: f32) -> f32 {
    (v * 1000.0).round() / 1000.0
}

/// Deja solo caracteres visibles: sin controles ni marcas invisibles o que inviertan el texto.
fn clean_name(name: &str, max: usize) -> String {
    let hidden = |c: char| {
        c.is_control()
            || matches!(c, '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
    };
    let visible: String = name.chars().filter(|&c| !hidden(c)).collect();
    visible
        .trim()
        .chars()
        .take(max)
        .collect::<String>()
        .trim_end()
        .to_string()
}

impl Game {
    pub fn new(world: World) -> Self {
        let katana = random(world.katana_spots.len());
        let mut pickups = world.pickups.clone();
        pickups.push(world.katana_spots[katana].clone());
        let cars = (0..world.cars.len())
            .map(|i| new_car(&world, i, 0.0))
            .collect();
        let players: BTreeMap<Id, Player> = (1..=world.rules.npcs as Id)
            .map(|id| {
                let species = &world.rules.npc_species;
                let info = PlayerInfo {
                    id,
                    name: String::new(),
                    character: species[id as usize % species.len()].clone(),
                    npc: true,
                };
                let walk = Walk {
                    from: 0,
                    to: 0,
                    wait_until: 0.0,
                    flee_until: 0.0,
                    danger: [0.0; 2],
                };
                // Sin vida: aparecen en el primer `tick`.
                (id, Player::new(info, Some(walk), 0.0))
            })
            .collect();
        Game {
            now: 0.0,
            next_id: players.len() as Id + 1,
            players,
            cars,
            taken: vec![None; pickups.len()],
            pickups,
            katana,
            shots: vec![],
            fires: vec![],
            out: vec![],
            world,
        }
    }

    fn all(&mut self, m: ServerMsg) {
        self.out.push((To::All, m));
    }

    pub fn join(&mut self, name: &str, character: &str) -> Result<Id, &'static str> {
        let r = &self.world.rules;
        let name = clean_name(name, r.name_max);
        if name.is_empty() {
            return Err("Escribe un nombre para entrar.");
        }
        if !r.characters.iter().any(|c| c == character) {
            return Err("Ese personaje no existe.");
        }
        if self.humans().count() >= r.max_players {
            return Err("El servidor está lleno. Prueba en un rato.");
        }
        let id = self.next_id;
        self.next_id += 1;
        let info = PlayerInfo {
            id,
            name,
            character: character.to_string(),
            npc: false,
        };
        self.out.push((To::All, ServerMsg::Join(info.clone())));
        self.players.insert(id, Player::new(info, None, self.now));
        let welcome = ServerMsg::Welcome {
            id,
            players: self.players.values().map(|p| p.info.clone()).collect(),
            cars: self
                .cars
                .iter()
                .map(|c| CarInfo {
                    pose: c.pose,
                    driver: c.driver,
                    passengers: c.passengers.clone(),
                    sim: c.sim,
                    hp: c.hp,
                    exploded: c.exploded,
                })
                .collect(),
            pickups: self.taken.iter().map(Option::is_none).collect(),
            katana: self.katana,
            fires: self
                .fires
                .iter()
                .map(|f| [f.x, f.z, (f.until - self.now) as f32])
                .collect(),
        };
        self.out.push((To::One(id), welcome));
        self.spawn(id);
        Ok(id)
    }

    pub fn leave(&mut self, id: Id) {
        if self.players.remove(&id).is_none() {
            return;
        }
        for i in 0..self.cars.len() {
            let c = &mut self.cars[i];
            let simulated = c.sim == Some(id);
            if simulated || c.occupants().any(|o| o == id) {
                c.remove(id);
                if simulated {
                    c.sim = None;
                    c.pose[7] = 0.0;
                }
                self.car_changed(i);
            }
        }
        self.all(ServerMsg::Leave { id });
    }

    fn spawn(&mut self, id: Id) {
        let npc = self.players.get(&id).is_some_and(|p| p.npc.is_some());
        let node = if npc { self.npc_spawn() } else { 0 };
        let p = if npc {
            self.world.walk[node].p
        } else {
            self.world.spawns[random(self.world.spawns.len())]
        };
        let w = &self.world.weapons[&Weapon::Pistol];
        let full = w.magazine + w.reserve;
        let now = self.now;
        let hp = self.world.rules.max_hp;
        let Some(pl) = self.players.get_mut(&id) else {
            return;
        };
        pl.epoch += 1;
        pl.pos = p;
        pl.hp = hp;
        (pl.hits, pl.lost) = (0, 0);
        pl.weapon = Weapon::Pistol;
        pl.ammo = BTreeMap::from([(Weapon::Pistol, full)]);
        pl.burn_until = 0.0;
        pl.budget = Budget::new(now);
        if let Some(w) = &mut pl.npc {
            (w.from, w.to) = (node, node);
            (w.wait_until, w.flee_until) = (0.0, 0.0);
        }
        let e = pl.epoch;
        self.all(ServerMsg::Spawn { id, e, p });
    }

    fn humans(&self) -> impl Iterator<Item = (&Id, &Player)> {
        self.players.iter().filter(|(_, p)| p.npc.is_none())
    }

    /// Punto al azar lejos de los jugadores; si todos están cerca de alguno, cualquiera.
    fn npc_spawn(&self) -> usize {
        let walk = &self.world.walk;
        let far: Vec<usize> = (0..walk.len())
            .filter(|&i| {
                let [x, _, z] = walk[i].p;
                self.humans()
                    .all(|(_, p)| dist(x, z, p.pos[0], p.pos[2]) > NPC_SPAWN_GAP)
            })
            .collect();
        if far.is_empty() {
            random(walk.len())
        } else {
            far[random(far.len())]
        }
    }

    /// Los peatones cerca de (x, z) huyen de `danger`.
    fn scare(&mut self, x: f32, z: f32, danger: [f32; 2]) {
        let r = &self.world.rules;
        let away = |i: usize| {
            let [x, _, z] = self.world.walk[i].p;
            dist(x, z, danger[0], danger[1])
        };
        for p in self.players.values_mut() {
            let Some(w) = &mut p.npc else { continue };
            if dist(p.pos[0], p.pos[2], x, z) > r.npc_scare_radius {
                continue;
            }
            // Asustado de nuevo no cambia de rumbo: con cada bala daría media vuelta.
            if w.flee_until <= self.now && away(w.from) > away(w.to) {
                (w.from, w.to) = (w.to, w.from);
            }
            w.flee_until = self.now + r.npc_flee_time as f64;
            w.danger = danger;
        }
    }

    fn step_npcs(&mut self, dt: f32) {
        let (now, nodes, r) = (self.now, &self.world.walk, &self.world.rules);
        let on_car = |x: f32, z: f32| {
            self.cars.iter().zip(&self.world.cars).any(|(c, d)| {
                let (f, s) = c.local(x, z);
                // Una avioneta en vuelo no estorba.
                c.pose[1] < 3.0
                    && f.abs() <= d.half_length + BODY_RADIUS
                    && s.abs() <= d.half_width + BODY_RADIUS
            })
        };
        for p in self.players.values_mut().filter(|p| p.alive()) {
            let Some(w) = &mut p.npc else { continue };
            let fleeing = w.flee_until > now;
            let running = fleeing || p.burn_until > now;
            if !running && w.wait_until > now {
                p.anim = IDLE;
                continue;
            }
            let (anim, speed) = if running {
                (RUN, r.npc_run_speed)
            } else {
                (WALK, r.npc_walk_speed)
            };
            p.anim = anim;
            let [x, _, z] = p.pos;
            let [tx, ty, tz] = nodes[w.to].p;
            let left = dist(x, z, tx, tz);
            if left <= speed * dt {
                p.pos = [tx, ty, tz];
                // Sin volver sobre sus pasos, salvo en un callejón sin salida.
                let mut next: Vec<usize> = nodes[w.to].links.iter().map(|l| l.0).collect();
                if next.len() > 1 {
                    next.retain(|&n| n != w.from);
                }
                let away =
                    |n: &usize| dist(nodes[*n].p[0], nodes[*n].p[2], w.danger[0], w.danger[1]);
                let go = if fleeing {
                    next.iter()
                        .copied()
                        .max_by(|a, b| away(a).total_cmp(&away(b)))
                } else {
                    next.get(random(next.len().max(1))).copied()
                };
                (w.from, w.to) = (w.to, go.unwrap_or(w.to));
                if !running && random(5) == 0 {
                    w.wait_until = now + 2.0 + random(5) as f64;
                }
                continue;
            }
            let (dx, dz) = dir(x, z, tx, tz);
            let (nx, nz) = (x + dx * speed * dt, z + dz * speed * dt);
            if on_car(nx, nz) && !on_car(x, z) {
                (w.from, w.to) = (w.to, w.from);
                w.wait_until = now + 1.0;
                continue;
            }
            // Igual que `walkHeight`: la calzada de un cruce está a 0 y la vereda más arriba.
            let [fx, _, fz] = nodes[w.from].p;
            let crossing = nodes[w.from].links.contains(&(w.to, true));
            let on_road = crossing && left.min(dist(x, z, fx, fz)) > 0.45;
            p.pos = [nx, if on_road { 0.0 } else { ty }, nz];
            p.facing = dx.atan2(dz);
        }
    }

    fn car_changed(&mut self, car: usize) {
        let c = &self.cars[car];
        let m = ServerMsg::Car {
            car,
            driver: c.driver,
            passengers: c.passengers.clone(),
            sim: c.sim,
        };
        self.all(m);
    }

    /// Auto en el que va, al volante o de pasajero.
    fn riding(&self, id: Id) -> Option<usize> {
        self.cars
            .iter()
            .position(|c| c.occupants().any(|o| o == id))
    }

    pub fn handle(&mut self, id: Id, msg: ClientMsg) {
        if !self.players.get(&id).is_some_and(Player::alive) {
            // Caído no hace nada, pero los autos que simula siguen rodando.
            if let ClientMsg::State { cars, .. } = msg {
                self.move_cars(id, cars);
            }
            return;
        }
        match msg {
            ClientMsg::Join { .. } => {}
            ClientMsg::State { e, p, a, w, cars } => {
                self.move_cars(id, cars);
                self.move_player(id, e, p, a, w);
            }
            ClientMsg::Shoot { w, dx, dz, range } => self.shoot(id, w, dx, dz, range),
            ClientMsg::Punch { heavy, f } => self.punch(id, heavy, f),
            ClientMsg::Enter { car, steal } => self.enter(id, car, steal),
            ClientMsg::Exit => {
                if let Some(i) = self.riding(id) {
                    self.cars[i].remove(id);
                    let until = self.now + 1.0;
                    let p = self.players.get_mut(&id).expect("vivo");
                    p.run_over_until = until;
                    p.budget = Budget::new(self.now);
                    self.car_changed(i);
                }
            }
            ClientMsg::Claim { car } => self.claim(id, car),
            ClientMsg::Impact { car, mut hit } => {
                let v = [
                    hit.damage, hit.lx, hit.ly, hit.lz, hit.nx, hit.ny, hit.nz, hit.radius,
                    hit.depth,
                ];
                if v.iter().all(|n| n.is_finite() && n.abs() < 100.0)
                    && self.cars.get(car).is_some_and(|c| c.sim == Some(id))
                {
                    // Tope del daño por choque de `vehicle-damage.ts`; lo explosivo solo lo decide el servidor.
                    hit.damage = hit.damage.clamp(0.0, 26.0);
                    hit.explosive = false;
                    self.hit_car(car, hit, None);
                }
            }
        }
    }

    fn move_player(&mut self, id: Id, e: u32, p: [f32; 4], a: u8, w: Weapon) {
        if p.iter().any(|v| !v.is_finite()) || self.riding(id).is_some() {
            return;
        }
        let now = self.now;
        let [bx, bz] = self.world.bounds;
        let pl = self.players.get_mut(&id).expect("vivo");
        if e != pl.epoch {
            return;
        }
        if pl.ammo.contains_key(&w) {
            pl.weapon = w;
        }
        // shortcut: solo limita la velocidad, no detecta a quien atraviese muros; validar con rayos si aparecen trampas.
        let inside = p[0].abs() <= bx + 1.0 && p[2].abs() <= bz + 1.0 && p[1].abs() < 40.0;
        if !inside
            || !pl
                .budget
                .spend(dist(p[0], p[2], pl.pos[0], pl.pos[2]), FOOT_SPEED, now)
        {
            pl.epoch += 1;
            pl.budget = Budget::new(now);
            let m = ServerMsg::Fix {
                e: pl.epoch,
                p: pl.pos,
            };
            self.out.push((To::One(id), m));
            return;
        }
        pl.pos = [p[0], p[1], p[2]];
        pl.facing = p[3];
        pl.anim = a;
    }

    fn move_cars(&mut self, id: Id, cars: Vec<(usize, Pose)>) {
        let [bx, bz] = self.world.bounds;
        for (i, pose) in cars {
            let Some(c) = self.cars.get_mut(i).filter(|c| c.sim == Some(id)) else {
                continue;
            };
            if pose.iter().any(|v| !v.is_finite()) {
                continue;
            }
            let inside = pose[0].abs() <= bx + 4.0
                && pose[2].abs() <= bz + 4.0
                && pose[1].abs() < 60.0
                && pose[7].abs() <= CAR_SPEED;
            if !inside
                || !c.budget.spend(
                    dist(pose[0], pose[2], c.pose[0], c.pose[2]),
                    CAR_SPEED,
                    self.now,
                )
            {
                c.budget = Budget::new(self.now);
                let m = ServerMsg::Fixcar {
                    car: i,
                    pose: c.pose,
                };
                self.out.push((To::One(id), m));
                continue;
            }
            c.pose = pose;
            c.dirty = true;
            c.moved_at = self.now;
            for id in c.occupants() {
                if let Some(p) = self.players.get_mut(&id) {
                    p.pos = [pose[0], pose[1], pose[2]];
                    p.facing = c.yaw();
                }
            }
        }
    }

    fn enter(&mut self, id: Id, car: usize, steal: bool) {
        let Some(c) = self.cars.get(car) else { return };
        let p = &self.players[&id];
        if c.exploded
            || self.riding(id).is_some()
            || dist(p.pos[0], p.pos[2], c.pose[0], c.pose[2]) > STEAL_REACH
            || (c.driver.is_some() && c.speed() > self.world.rules.steal_speed)
        {
            return;
        }
        if c.driver.is_some() && !steal {
            // Un asiento es del conductor.
            if c.passengers.len() + 1 < self.world.cars[car].seats {
                self.cars[car].passengers.push(id);
                self.car_changed(car);
            }
            return;
        }
        if let Some(old) = c.driver.and_then(|d| self.players.get_mut(&d)) {
            old.budget = Budget::new(self.now);
            old.run_over_until = self.now + 1.0;
        }
        let c = &mut self.cars[car];
        c.driver = Some(id);
        c.sim = Some(id);
        self.car_changed(car);
    }

    fn claim(&mut self, id: Id, car: usize) {
        let me = self.players[&id].pos;
        let reach = self.world.rules.claim_radius + SLACK;
        let now = self.now;
        // Solo quien está cerca toma un auto sin conductor que nadie esté moviendo.
        let ok = self.cars.get(car).is_some_and(|c| {
            c.driver.is_none()
                && c.sim != Some(id)
                && (c.sim.is_none() || now - c.moved_at > 0.5)
                && dist(me[0], me[2], c.pose[0], c.pose[2]) <= reach
        });
        if ok {
            self.cars[car].sim = Some(id);
            self.cars[car].budget = Budget::new(now);
            self.car_changed(car);
        }
    }

    fn shoot(&mut self, id: Id, w: Weapon, dx: f32, dz: f32, range: f32) {
        let len = dx.hypot(dz);
        if !len.is_finite() || len < 1e-3 || !range.is_finite() || self.riding(id).is_some() {
            return;
        }
        let (dx, dz) = (dx / len, dz / len);
        let def = &self.world.weapons[&w];
        let p = self.players.get_mut(&id).expect("vivo");
        // Un cuarto de segundo de tolerancia: la red puede entregar juntos disparos bien espaciados.
        // shortcut: no se exige el tiempo de recarga, solo la munición total; agregarlo si aparecen trampas.
        if self.now < p.next_shot - 0.25 || !p.ammo.contains_key(&w) {
            return;
        }
        if def.kind != Kind::Melee {
            let ammo = p.ammo.get_mut(&w).expect("la tiene");
            if *ammo == 0 {
                return;
            }
            *ammo -= 1;
        }
        p.next_shot = p.next_shot.max(self.now - 0.25) + def.interval as f64;
        p.weapon = w;
        p.facing = dx.atan2(dz);
        let pos = p.pos;
        if def.kind == Kind::Melee {
            let (damage, reach) = (def.damage, def.range + 0.4);
            self.out
                .push((To::Except(id), ServerMsg::Swing { id, w: Some(w) }));
            let arc = self.world.rules.slash_arc;
            for t in self.near(id, dx.atan2(dz), reach, arc) {
                self.hurt(t, Some(id), How::Katana, damage, dx, dz);
            }
            return;
        }
        let gun = def.kind == Kind::Gun;
        let range = if def.kind == Kind::Thrown {
            range.clamp(1.5, def.range)
        } else {
            def.range
        };
        let from = [
            pos[0] + dx * MUZZLE_FORWARD,
            pos[1] + MUZZLE_HEIGHT,
            pos[2] + dz * MUZZLE_FORWARD,
        ];
        self.shots.push(Shot {
            by: id,
            weapon: w,
            pos: from,
            dx,
            dz,
            left: range,
        });
        self.out.push((
            To::Except(id),
            ServerMsg::Shot {
                id,
                w,
                p: from,
                dx,
                dz,
                range,
            },
        ));
        if gun {
            self.scare(pos[0], pos[2], [pos[0], pos[2]]);
        }
    }

    /// Jugadores a pie dentro del arco, del más cercano al más lejano.
    fn near(&self, id: Id, facing: f32, reach: f32, arc: f32) -> Vec<Id> {
        let me = self.players[&id].pos;
        let mut v: Vec<(f32, Id)> = self
            .players
            .iter()
            .filter(|&(&o, p)| {
                o != id
                    && p.alive()
                    && (p.pos[1] - me[1]).abs() < 1.5
                    && in_arc(p.pos[0] - me[0], p.pos[2] - me[2], facing, reach, arc)
            })
            .filter(|&(&o, _)| self.riding(o).is_none())
            .map(|(&o, p)| (dist(p.pos[0], p.pos[2], me[0], me[2]), o))
            .collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        v.into_iter().map(|(_, o)| o).collect()
    }

    fn punch(&mut self, id: Id, heavy: bool, f: f32) {
        let p = &self.players[&id];
        if !f.is_finite() || self.now < p.next_punch - 0.1 || self.riding(id).is_some() {
            return;
        }
        let r = &self.world.rules;
        let (damage, how) = if heavy {
            (r.punch_damage[1], How::Bonk)
        } else {
            (r.punch_damage[0], How::Punch)
        };
        let target = self
            .near(id, f, r.punch_reach + 0.4, r.punch_arc)
            .first()
            .copied();
        let next = self.now + r.punch_cooldown as f64;
        let p = self.players.get_mut(&id).expect("vivo");
        p.next_punch = next;
        p.facing = f;
        self.out
            .push((To::Except(id), ServerMsg::Swing { id, w: None }));
        if let Some(t) = target {
            self.hurt(t, Some(id), how, damage, f.sin(), f.cos());
        }
    }

    fn hurt(&mut self, id: Id, by: Option<Id>, how: How, damage: f32, dx: f32, dz: f32) {
        let Some(p) = self.players.get_mut(&id).filter(|p| p.alive()) else {
            return;
        };
        p.hp -= damage;
        p.tear(how, &self.world.rules);
        let (hp, lost, [x, _, z]) = (p.hp, p.lost, p.pos);
        let from = by
            .and_then(|b| self.players.get(&b))
            .map_or([x, z], |b| [b.pos[0], b.pos[2]]);
        self.scare(x, z, from);
        if hp > 0.0 {
            self.all(ServerMsg::Hurt {
                id,
                by,
                how,
                dx,
                dz,
                lost,
            });
            return;
        }
        let p = self.players.get_mut(&id).expect("vivo");
        p.hp = 0.0;
        p.burn_until = 0.0;
        p.respawn_at = self.now + self.world.rules.respawn_time as f64;
        if let Some(i) = self.riding(id) {
            self.cars[i].remove(id);
            self.car_changed(i);
        }
        self.all(ServerMsg::Died {
            id,
            by,
            how,
            dx,
            dz,
            lost,
        });
    }

    /// Mismas etapas que `applyVehicleImpact`: primero arde y después explota.
    fn hit_car(&mut self, i: usize, hit: Impact, by: Option<Id>) {
        let (max, now) = (self.world.cars[i].hp, self.now);
        let (ratio, burn) = (
            self.world.rules.car_burn_ratio,
            self.world.rules.car_burn_time,
        );
        let c = &mut self.cars[i];
        if c.exploded {
            return;
        }
        c.last_hit_by = by.or(c.last_hit_by);
        c.hp = (c.hp - hit.damage).max(0.0);
        if let Some(until) = c.burns_until {
            let left = if hit.explosive && hit.damage >= 45.0 {
                0.0
            } else {
                ((until - now) as f32 - hit.damage * 0.018).max(0.25)
            };
            c.burns_until = Some(now + left as f64);
        } else if c.hp / max <= ratio {
            c.burns_until = Some(
                now + if hit.explosive && c.hp == 0.0 {
                    0.45
                } else {
                    burn as f64
                },
            );
        }
        self.all(ServerMsg::Hit { car: i, hit });
    }

    fn explode(&mut self, i: usize) {
        let now = self.now;
        let r = &self.world.rules;
        let (lethal, radius, damage, max_hp) =
            (r.blast_lethal, r.blast_radius, r.blast_damage, r.max_hp);
        let (car_radius, car_damage, back) =
            (r.car_blast_radius, r.car_blast_damage, r.car_respawn as f64);
        let c = &mut self.cars[i];
        c.exploded = true;
        c.hp = 0.0;
        c.burns_until = None;
        c.respawn_at = now + back;
        let ([x, _, z, ..], by) = (c.pose, c.last_hit_by);
        let occupants: Vec<Id> = c.occupants().collect();

        self.scare(x, z, [x, z]);
        // Alguien tiene que simular a los autos sueltos que van a salir volando: el jugador más cercano.
        let nearest = self
            .humans()
            .map(|(&id, p)| (dist(p.pos[0], p.pos[2], x, z), id))
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|n| n.1);
        for j in 0..self.cars.len() {
            let c = &mut self.cars[j];
            if c.sim.is_none() && dist(c.pose[0], c.pose[2], x, z) <= car_radius {
                c.sim = nearest;
                c.budget = Budget::new(now);
                self.car_changed(j);
            }
        }
        self.all(ServerMsg::Boom { car: i });
        for d in occupants {
            self.hurt(d, by, How::Boom, max_hp, 0.0, 0.0);
        }
        let near: Vec<_> = self
            .players
            .iter()
            .filter(|&(&id, _)| self.riding(id).is_none())
            .map(|(&id, p)| (id, p.pos))
            .collect();
        for (id, p) in near {
            let d = dist(p[0], p[2], x, z);
            if d > radius {
                continue;
            }
            let (dx, dz) = dir(x, z, p[0], p[2]);
            self.hurt(
                id,
                by,
                How::Boom,
                if d <= lethal {
                    max_hp
                } else {
                    damage * (1.0 - d / radius).max(0.25)
                },
                dx,
                dz,
            );
        }
        for j in 0..self.cars.len() {
            let [cx, _, cz, ..] = self.cars[j].pose;
            let d = dist(cx, cz, x, z);
            if j != i && d <= car_radius {
                let k = (1.0 - d / car_radius).max(0.15);
                let (dx, dz) = dir(x, z, cx, cz);
                let hit = self.impact(
                    j,
                    x,
                    z,
                    dx,
                    dz,
                    car_damage * k,
                    0.85 + k * 0.55,
                    0.14 + k * 0.16,
                    true,
                );
                self.hit_car(j, hit, by);
            }
        }
    }

    /// Abolladura en el borde del auto `i` más cercano a (x, z), empujando en la dirección (dx, dz).
    #[allow(clippy::too_many_arguments)]
    fn impact(
        &self,
        i: usize,
        x: f32,
        z: f32,
        dx: f32,
        dz: f32,
        damage: f32,
        radius: f32,
        depth: f32,
        explosive: bool,
    ) -> Impact {
        let (c, def) = (&self.cars[i], &self.world.cars[i]);
        let ((f, r), (nf, nr)) = (c.local(x, z), c.local_dir(dx, dz));
        Impact {
            damage,
            lx: r.clamp(-def.half_width, def.half_width),
            ly: 0.0,
            lz: f.clamp(-def.half_length, def.half_length),
            nx: nr,
            ny: 0.05,
            nz: nf,
            radius,
            depth,
            explosive,
        }
    }

    pub fn tick(&mut self, dt: f32) {
        self.now += dt as f64;
        self.step_shots(dt);
        self.step_fire(dt);
        self.step_cars();
        self.step_pickups();
        self.step_npcs(dt);
        let back: Vec<Id> = self
            .players
            .iter()
            .filter(|(_, p)| !p.alive() && self.now >= p.respawn_at)
            .map(|(&id, _)| id)
            .collect();
        for id in back {
            self.spawn(id);
        }
        let p = self
            .players
            .iter()
            .map(|(&id, p)| {
                let [x, y, z] = p.pos.map(round);
                let car = self.riding(id);
                (
                    id,
                    x,
                    y,
                    z,
                    round(p.facing),
                    p.anim,
                    p.weapon,
                    p.hp.ceil() as u32,
                    car,
                    p.burn_until > self.now,
                    p.lost,
                )
            })
            .collect();
        let c = self
            .cars
            .iter_mut()
            .enumerate()
            .filter_map(|(i, c)| std::mem::take(&mut c.dirty).then(|| (i, c.pose.map(round))))
            .collect();
        self.all(ServerMsg::Snap { ts: self.now, p, c });
    }

    fn step_shots(&mut self, dt: f32) {
        let mut shots = std::mem::take(&mut self.shots);
        shots.retain_mut(|s| !self.step_shot(s, dt));
        self.shots = shots;
    }

    /// Avanza una bala; `true` si terminó.
    fn step_shot(&mut self, s: &mut Shot, dt: f32) -> bool {
        let def = &self.world.weapons[&s.weapon];
        let (burst, damage, kind, len) = (
            def.burst,
            def.damage,
            def.kind,
            (def.speed * dt).min(s.left),
        );
        let mut best = self.world.raycast(s.pos, s.dx, s.dz, len);
        let closer = |d: f32, best: Option<f32>| best.is_none_or(|b| d < b);
        let (mut player, mut car) = (None, None);
        for (&id, p) in &self.players {
            if id == s.by
                || !p.alive()
                || (p.pos[1] + 0.5 - s.pos[1]).abs() > 1.0
                || self.riding(id).is_some()
            {
                continue;
            }
            if let Some(d) = ray_circle(s, len, p.pos[0], p.pos[2], BODY_RADIUS + def.radius)
                .filter(|&d| closer(d, best))
            {
                (best, player) = (Some(d), Some(id));
            }
        }
        for (i, c) in self.cars.iter().enumerate() {
            let d = &self.world.cars[i];
            let ((f, r), (df, dr)) = (c.local(s.pos[0], s.pos[2]), c.local_dir(s.dx, s.dz));
            let axes = [
                (f, df, d.half_length + def.radius),
                (r, dr, d.half_width + def.radius),
            ];
            if let Some(d) =
                slabs(&axes, len).filter(|&d| (c.pose[1] - s.pos[1]).abs() < 1.5 && closer(d, best))
            {
                (best, player, car) = (Some(d), None, Some(i));
            }
        }
        let go = best.unwrap_or(len);
        s.pos[0] += s.dx * go;
        s.pos[2] += s.dz * go;
        s.left -= go;
        let ended = s.left <= 1e-4;
        if best.is_none() && !ended {
            return false;
        }
        if best.is_none() && burst <= 0.0 {
            return true;
        }
        let [x, _, z] = s.pos;
        if kind == Kind::Thrown {
            self.fires.push(Fire {
                x,
                z,
                until: self.now + self.world.rules.fire_time as f64,
                by: s.by,
            });
            self.all(ServerMsg::Fire { x, z });
            self.scare(x, z, [x, z]);
        } else if burst > 0.0 {
            let hit: Vec<_> = self
                .players
                .iter()
                .filter(|&(&id, p)| {
                    id != s.by
                        && dist(p.pos[0], p.pos[2], x, z) <= burst
                        && self.riding(id).is_none()
                })
                .map(|(&id, p)| (id, dir(x, z, p.pos[0], p.pos[2])))
                .collect();
            for (id, (dx, dz)) in hit {
                self.hurt(id, Some(s.by), s.weapon.into(), damage, dx, dz);
            }
        } else if let Some(id) = player {
            self.hurt(id, Some(s.by), s.weapon.into(), damage, s.dx, s.dz);
        }
        let (dmg, radius, depth, boom) = match kind {
            Kind::Thrown => (self.world.rules.fire_car_damage, 0.36, 0.05, false),
            _ if burst > 0.0 => (85.0, 1.0, 0.22, true),
            _ => (8.0, 0.36, 0.05, false),
        };
        for i in 0..self.cars.len() {
            let (f, r) = self.cars[i].local(x, z);
            let d = &self.world.cars[i];
            let gap = (f.abs() - d.half_length)
                .max(0.0)
                .hypot((r.abs() - d.half_width).max(0.0));
            if car == Some(i) || (burst > 0.0 && gap <= burst) {
                let hit = self.impact(i, x, z, s.dx, s.dz, dmg, radius, depth, boom);
                self.hit_car(i, hit, Some(s.by));
            }
        }
        true
    }

    fn step_fire(&mut self, dt: f32) {
        let now = self.now;
        self.fires.retain(|f| f.until > now);
        let (radius, burn, dps) = (
            self.world.weapons[&Weapon::Molotov].burst,
            self.world.rules.burn_time as f64,
            self.world.rules.burn_dps,
        );
        let ids: Vec<Id> = self
            .players
            .iter()
            .filter(|(_, p)| p.alive())
            .map(|(&id, _)| id)
            .collect();
        for id in ids {
            let riding = self.riding(id).is_some();
            let p = self.players.get_mut(&id).expect("listado");
            if riding {
                p.burn_until = 0.0;
                continue;
            }
            if let Some(f) = self
                .fires
                .iter()
                .find(|f| p.pos[1] < 2.0 && dist(f.x, f.z, p.pos[0], p.pos[2]) <= radius)
            {
                (p.burn_until, p.burned_by) = (now + burn, Some(f.by));
            }
            if p.burn_until > now {
                if p.hp > dps * dt {
                    p.hp -= dps * dt;
                } else {
                    let by = p.burned_by;
                    self.hurt(id, by, How::Molotov, dps, 0.0, 0.0);
                }
            }
        }
    }

    fn step_cars(&mut self) {
        let now = self.now;
        for i in 0..self.cars.len() {
            let c = &self.cars[i];
            if c.burns_until.is_some_and(|t| now >= t) {
                self.explode(i);
            } else if (c.exploded && now >= c.respawn_at) || c.pose[1] < -8.0 {
                for d in c.occupants().collect::<Vec<_>>() {
                    self.hurt(d, None, How::Water, f32::MAX, 0.0, 0.0);
                }
                self.cars[i] = new_car(&self.world, i, now);
                let pose = self.cars[i].pose;
                self.car_changed(i);
                self.all(ServerMsg::Reset { car: i, pose });
            } else if now - c.moved_at < 0.2 {
                self.run_over(i);
            }
        }
    }

    fn run_over(&mut self, i: usize) {
        let c = &self.cars[i];
        let speed = c.speed();
        let Some(damage) = self
            .world
            .rules
            .run_over
            .iter()
            .rev()
            .find(|r| speed >= r[0])
            .map(|r| r[1])
        else {
            return;
        };
        let def = &self.world.cars[i];
        let (s, co) = c.yaw().sin_cos();
        let sign = c.pose[7].signum();
        let hit: Vec<Id> = self
            .players
            .iter()
            .filter(|&(&id, p)| {
                let (f, r) = c.local(p.pos[0], p.pos[2]);
                p.alive()
                    && self.now >= p.run_over_until
                    && f.abs() <= def.half_length + 0.3
                    && r.abs() <= def.half_width + 0.3
                    && (p.pos[1] + 0.5 - c.pose[1]).abs() < 1.2
                    && self.riding(id).is_none()
            })
            .map(|(&id, _)| id)
            .collect();
        let by = c.driver.or(c.sim);
        for id in hit {
            let p = self.players.get_mut(&id).expect("listado");
            p.run_over_until = self.now + 1.0;
            if speed >= self.world.rules.shatter_speed {
                p.lost = ALL_PARTS;
            }
            self.hurt(
                id,
                by.filter(|&b| b != id),
                How::Car,
                damage,
                s * sign,
                co * sign,
            );
        }
    }

    fn step_pickups(&mut self) {
        for i in 0..self.pickups.len() {
            if let Some(at) = self.taken[i] {
                if self.now >= at {
                    self.taken[i] = None;
                    self.all(ServerMsg::Pickup { i, id: None });
                }
                continue;
            }
            let s = &self.pickups[i];
            let reach = self.world.rules.pickup_radius;
            let who = self.humans().find(|&(&id, p)| {
                p.alive()
                    && dist(p.pos[0], p.pos[2], s.x, s.z) <= reach
                    && (!s.ammo_only || p.ammo.contains_key(&s.weapon))
                    && self.riding(id).is_none()
            });
            let Some((&id, _)) = who else { continue };
            let def = &self.world.weapons[&s.weapon];
            let (w, amount) = (s.weapon, s.amount);
            self.taken[i] = Some(self.now + s.respawn as f64);
            self.players
                .get_mut(&id)
                .expect("encontrado")
                .ammo
                .entry(w)
                .and_modify(|a| *a = (*a + amount).min(def.magazine + def.max_reserve))
                .or_insert(def.magazine + def.reserve);
            self.all(ServerMsg::Pickup { i, id: Some(id) });
        }
    }
}

fn new_car(world: &World, i: usize, now: f64) -> Car {
    let d = &world.cars[i];
    let (s, c) = (d.yaw / 2.0).sin_cos();
    Car {
        pose: [d.x, d.y, d.z, 0.0, s, 0.0, c, 0.0, 0.0],
        driver: None,
        passengers: vec![],
        sim: None,
        moved_at: f64::MIN,
        dirty: false,
        hp: d.hp,
        burns_until: None,
        exploded: false,
        respawn_at: 0.0,
        last_hit_by: None,
        budget: Budget::new(now),
    }
}

/// Distancia a lo largo de la bala donde entra en el círculo (0 si ya está dentro).
fn ray_circle(s: &Shot, len: f32, cx: f32, cz: f32, r: f32) -> Option<f32> {
    let (fx, fz) = (s.pos[0] - cx, s.pos[2] - cz);
    let c = fx * fx + fz * fz - r * r;
    if c <= 0.0 {
        return Some(0.0);
    }
    let b = fx * s.dx + fz * s.dz;
    let disc = b * b - c;
    let t = -b - disc.max(0.0).sqrt();
    (disc >= 0.0 && (0.0..=len).contains(&t)).then_some(t)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> Game {
        let mut w = World::load();
        w.boxes.clear();
        w.rules.npcs = 0;
        Game::new(w)
    }

    fn with_npcs(n: usize) -> Game {
        let mut w = World::load();
        w.rules.npcs = n;
        let mut g = Game::new(w);
        g.tick(0.05);
        g
    }

    #[test]
    fn los_peatones_pasean_sin_ocupar_cupo_ni_tomar_cajitas() {
        let mut g = with_npcs(16);
        let start: Vec<V3> = g.players.values().map(|p| p.pos).collect();
        for i in 0..32 {
            g.join(&format!("bot {i}"), "cat").unwrap();
        }
        assert!(g.join("uno más", "cat").is_err());
        for p in g.players.values_mut().filter(|p| p.npc.is_none()) {
            p.pos = [500.0, 0.0, 500.0];
        }
        g.out.clear();
        let [bx, bz] = g.world.bounds;
        let mut last: Vec<V3> = g.players.values().map(|p| p.pos).collect();
        for _ in 0..20 * 120 {
            g.tick(0.05);
            for (p, l) in g.players.values().zip(&mut last) {
                assert!(dist(p.pos[0], p.pos[2], l[0], l[2]) < 0.2, "saltó");
                assert!(p.npc.is_none() || (p.pos[0].abs() <= bx && p.pos[2].abs() <= bz));
                *l = p.pos;
            }
        }
        let moved = g
            .players
            .values()
            .zip(&start)
            .filter(|(p, s)| dist(p.pos[0], p.pos[2], s[0], s[2]) > 3.0);
        assert!(moved.count() > 8);
        assert_eq!(sent(&g, |m| matches!(m, ServerMsg::Pickup { .. })), 0);
    }

    #[test]
    fn un_peaton_huye_muere_y_vuelve_lejos() {
        let mut g = with_npcs(1);
        let a = g.join("Ana", "cat").unwrap();
        let [x, _, z] = g.players[&1].pos;
        put(&mut g, a, x, z - 3.0);
        g.world.boxes.clear();
        g.cars.clear();
        g.world.cars.clear();
        g.handle(
            a,
            ClientMsg::Shoot {
                w: Weapon::Pistol,
                dx: 0.0,
                dz: -1.0,
                range: 15.0,
            },
        );
        run(&mut g, 3.0);
        let [x, _, z] = g.players[&1].pos;
        let me = g.players[&a].pos;
        assert_eq!(g.players[&1].anim, RUN);
        assert!(dist(x, z, me[0], me[2]) > 6.0);
        g.hurt(1, Some(a), How::Pistol, 500.0, 0.0, 1.0);
        assert!(!g.players[&1].alive());
        run(&mut g, 4.1);
        let [x, _, z] = g.players[&1].pos;
        assert!(g.players[&1].alive() && dist(x, z, me[0], me[2]) > NPC_SPAWN_GAP - 1.0);
    }

    #[test]
    fn una_explosion_no_le_da_autos_a_los_peatones() {
        let mut g = with_npcs(16);
        let a = g.join("Ana", "cat").unwrap();
        put(&mut g, a, 500.0, 500.0);
        for i in 0..g.cars.len() {
            g.explode(i);
        }
        assert!(g.cars.iter().all(|c| c.sim.is_none_or(|s| s == a)));
    }

    fn put(g: &mut Game, id: Id, x: f32, z: f32) {
        g.players.get_mut(&id).unwrap().pos = [x, 0.0, z];
    }

    fn two(g: &mut Game) -> (Id, Id) {
        let (a, b) = (
            g.join("Ana", "cat").unwrap(),
            g.join("Beto", "cat").unwrap(),
        );
        // Rincón sin cajitas ni autos.
        put(g, a, 50.0, -40.0);
        put(g, b, 50.0, -36.0);
        g.out.clear();
        (a, b)
    }

    fn run(g: &mut Game, seconds: f32) {
        for _ in 0..(seconds * 20.0).round() as usize {
            g.tick(0.05);
        }
    }

    fn sent(g: &Game, f: impl Fn(&ServerMsg) -> bool) -> usize {
        g.out.iter().filter(|(_, m)| f(m)).count()
    }

    fn state(g: &Game, id: Id, x: f32, z: f32) -> ClientMsg {
        ClientMsg::State {
            e: g.players[&id].epoch,
            p: [x, 0.0, z, 0.0],
            a: 1,
            w: Weapon::Pistol,
            cars: vec![],
        }
    }

    #[test]
    fn entrar_valida_nombre_personaje_y_cupo() {
        let mut g = game();
        assert!(g.join(" \u{202E}\n ", "cat").is_err());
        assert!(g.join("Ana", "dragon").is_err());
        let id = g.join("  Ana con un nombre larguísimo ", "cat").unwrap();
        assert_eq!(g.players[&id].info.name.chars().count(), 16);
        for i in 1..32 {
            g.join(&format!("bot {i}"), "cat").unwrap();
        }
        assert!(g.join("uno más", "cat").is_err());
    }

    #[test]
    fn la_pistola_hiere_mata_y_se_reaparece() {
        let mut g = game();
        let (a, b) = two(&mut g);
        for _ in 0..4 {
            g.handle(
                a,
                ClientMsg::Shoot {
                    w: Weapon::Pistol,
                    dx: 0.0,
                    dz: 1.0,
                    range: 15.0,
                },
            );
            run(&mut g, 0.3);
        }
        assert_eq!(
            sent(&g, |m| matches!(m, ServerMsg::Hurt { id, .. } if *id == b)),
            3
        );
        assert_eq!(
            sent(
                &g,
                |m| matches!(m, ServerMsg::Died { id, by: Some(k), .. } if *id == b && *k == a)
            ),
            1
        );
        assert!(!g.players[&b].alive());
        run(&mut g, 4.1);
        assert_eq!(g.players[&b].hp, 100.0);
    }

    #[test]
    fn las_heridas_arrancan_partes_y_al_reaparecer_vuelven() {
        // Las zonas son al azar: se repite para cubrirlas.
        for _ in 0..200 {
            let mut g = game();
            let (a, b) = two(&mut g);
            let shot = |g: &mut Game, how, damage| {
                g.hurt(b, Some(a), how, damage, 0.0, 1.0);
                g.players[&b].lost
            };
            assert_eq!(shot(&mut g, How::Punch, 1.0), 0);
            assert_eq!(shot(&mut g, How::Pistol, 1.0), 0, "la primera solo marca");
            assert_eq!(shot(&mut g, How::Katana, 1.0).count_ones(), 1);
            for _ in 0..30 {
                shot(&mut g, How::Ak47, 1.0);
            }
            let lost = shot(&mut g, How::Katana, 1.0);
            assert_eq!(
                lost.count_ones(),
                2,
                "le quedan una pierna y el brazo del arma"
            );
            assert_eq!(lost & (1 << TORSO | 1 << ARM_R | 1 << SKULL), 0);
            assert_eq!(shot(&mut g, How::Bazooka, 100.0), ALL_PARTS);
            assert_eq!(
                sent(
                    &g,
                    |m| matches!(m, ServerMsg::Died { lost, .. } if *lost == ALL_PARTS)
                ),
                1
            );
            run(&mut g, 4.1);
            assert_eq!((g.players[&b].lost, g.players[&b].hits), (0, 0));
        }
    }

    #[test]
    fn los_edificios_frenan_las_balas() {
        let mut g = game();
        let (a, b) = two(&mut g);
        g.world
            .boxes
            .push([50.0, 1.0, -38.0, 2.0, 2.0, 0.2, 0.0, 0.0, 0.0, 1.0]);
        g.handle(
            a,
            ClientMsg::Shoot {
                w: Weapon::Pistol,
                dx: 0.0,
                dz: 1.0,
                range: 15.0,
            },
        );
        run(&mut g, 1.0);
        assert_eq!(g.players[&b].hp, 100.0);
    }

    #[test]
    fn no_se_dispara_sin_arma_sin_balas_ni_mas_rapido() {
        let mut g = game();
        let (a, _) = two(&mut g);
        g.handle(
            a,
            ClientMsg::Shoot {
                w: Weapon::Bazooka,
                dx: 0.0,
                dz: 1.0,
                range: 1.0,
            },
        );
        assert!(g.shots.is_empty());
        for _ in 0..50 {
            g.handle(
                a,
                ClientMsg::Shoot {
                    w: Weapon::Pistol,
                    dx: 0.0,
                    dz: 1.0,
                    range: 1.0,
                },
            );
        }
        assert!(g.shots.len() <= 4, "{}", g.shots.len());
        g.shots.clear();
        g.now += 10.0;
        g.players
            .get_mut(&a)
            .unwrap()
            .ammo
            .insert(Weapon::Pistol, 0);
        g.handle(
            a,
            ClientMsg::Shoot {
                w: Weapon::Pistol,
                dx: 0.0,
                dz: 1.0,
                range: 1.0,
            },
        );
        assert!(g.shots.is_empty());
    }

    #[test]
    fn una_cajita_es_de_uno_solo_y_vuelve() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let i = g
            .pickups
            .iter()
            .position(|p| p.weapon == Weapon::Ak47 && !p.ammo_only)
            .unwrap();
        let (x, z) = (g.pickups[i].x, g.pickups[i].z);
        put(&mut g, a, x, z);
        put(&mut g, b, x, z);
        run(&mut g, 0.1);
        assert_eq!(g.players[&a].ammo.get(&Weapon::Ak47), Some(&120));
        assert!(!g.players[&b].ammo.contains_key(&Weapon::Ak47));
        put(&mut g, a, 50.0, -40.0);
        put(&mut g, b, 50.0, -36.0);
        run(&mut g, 30.1);
        assert!(g.taken[i].is_none());
    }

    #[test]
    fn se_corrige_un_salto_imposible_y_se_ignora_lo_atrasado() {
        let mut g = game();
        let (a, _) = two(&mut g);
        run(&mut g, 0.1);
        let ok = state(&g, a, 50.0, -40.5);
        g.handle(a, ok);
        assert_eq!(g.players[&a].pos[2], -40.5);
        let (jump, late) = (state(&g, a, -50.0, 40.0), state(&g, a, 50.0, -41.0));
        g.handle(a, jump);
        assert_eq!(sent(&g, |m| matches!(m, ServerMsg::Fix { .. })), 1);
        g.handle(a, late);
        assert_eq!(g.players[&a].pos, [50.0, 0.0, -40.5]);
        g.handle(
            a,
            ClientMsg::State {
                e: g.players[&a].epoch,
                p: [f32::INFINITY, 0.0, 0.0, 0.0],
                a: 0,
                w: Weapon::Pistol,
                cars: vec![],
            },
        );
        assert_eq!(g.players[&a].pos, [50.0, 0.0, -40.5]);
    }

    #[test]
    fn el_golpe_solo_alcanza_al_frente_y_cerca() {
        let mut g = game();
        let (a, b) = two(&mut g);
        put(&mut g, b, 50.0, -39.0);
        g.handle(
            a,
            ClientMsg::Punch {
                heavy: false,
                f: std::f32::consts::PI,
            },
        );
        assert_eq!(g.players[&b].hp, 100.0);
        g.now += 1.0;
        g.handle(
            a,
            ClientMsg::Punch {
                heavy: true,
                f: 0.0,
            },
        );
        assert_eq!(g.players[&b].hp, 80.0);
    }

    #[test]
    fn la_molotov_quema_hasta_matar_a_quien_se_queda() {
        let mut g = game();
        let (a, b) = two(&mut g);
        g.players
            .get_mut(&a)
            .unwrap()
            .ammo
            .insert(Weapon::Molotov, 1);
        g.handle(
            a,
            ClientMsg::Shoot {
                w: Weapon::Molotov,
                dx: 0.0,
                dz: 1.0,
                range: 3.4,
            },
        );
        run(&mut g, 2.0);
        let hp = g.players[&b].hp;
        assert!(hp > 50.0 && hp < 90.0, "{hp}");
        run(&mut g, 4.5);
        assert_eq!(
            sent(
                &g,
                |m| matches!(m, ServerMsg::Died { id, by: Some(k), how: How::Molotov, .. } if *id == b && *k == a)
            ),
            1
        );
    }

    fn enter(car: usize) -> ClientMsg {
        ClientMsg::Enter { car, steal: false }
    }

    fn steal(car: usize) -> ClientMsg {
        ClientMsg::Enter { car, steal: true }
    }

    fn drive(g: &mut Game, id: Id, car: usize, speed: f32) {
        let mut pose = g.cars[car].pose;
        pose[7] = speed;
        g.handle(
            id,
            ClientMsg::State {
                e: 0,
                p: [0.0; 4],
                a: 0,
                w: Weapon::Pistol,
                cars: vec![(car, pose)],
            },
        );
    }

    #[test]
    fn un_auto_tiene_un_conductor_y_se_puede_robar_despacio() {
        let mut g = game();
        let (a, b) = two(&mut g);
        g.handle(a, enter(0));
        assert_eq!(g.cars[0].driver, None, "demasiado lejos");
        let (x, z) = (g.cars[0].pose[0], g.cars[0].pose[2]);
        put(&mut g, a, x + 1.5, z);
        put(&mut g, b, x - 1.5, z);
        g.handle(a, enter(0));
        assert_eq!((g.cars[0].driver, g.cars[0].sim), (Some(a), Some(a)));
        drive(&mut g, a, 0, 9.0);
        g.handle(b, steal(0));
        assert_eq!(g.cars[0].driver, Some(a), "va muy rápido");
        drive(&mut g, a, 0, 1.0);
        g.handle(b, steal(0));
        assert_eq!((g.cars[0].driver, g.cars[0].sim), (Some(b), Some(b)));
        // El que bajaron ya no mueve el auto.
        let before = g.cars[0].pose;
        drive(&mut g, a, 0, 9.0);
        assert_eq!(g.cars[0].pose, before);
        g.leave(b);
        assert_eq!((g.cars[0].driver, g.cars[0].sim), (None, None));
    }

    #[test]
    fn se_puede_ir_de_pasajero_hasta_llenar_los_asientos() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let c = g.join("Caro", "cat").unwrap();
        let (x, z) = (g.cars[0].pose[0], g.cars[0].pose[2]);
        for id in [a, b, c] {
            put(&mut g, id, x + 1.5, z);
            g.handle(id, enter(0));
        }
        // El compacto tiene dos asientos: Caro se queda abajo.
        assert_eq!(
            (g.cars[0].driver, &g.cars[0].passengers),
            (Some(a), &vec![b])
        );
        assert_eq!(g.riding(c), None);
        // El pasajero viaja con el auto, no dispara y no lo atropella su propio auto.
        g.cars[0].pose[0] += 1.0;
        put(&mut g, c, 50.0, -40.0);
        drive(&mut g, a, 0, 12.0);
        run(&mut g, 0.1);
        assert_eq!(g.players[&b].pos[0], g.cars[0].pose[0]);
        assert_eq!(g.players[&b].hp, 100.0);
        g.handle(
            b,
            ClientMsg::Shoot {
                w: Weapon::Pistol,
                dx: 0.0,
                dz: 1.0,
                range: 15.0,
            },
        );
        assert!(g.shots.is_empty());
        // Que el pasajero baje o se desconecte no frena al conductor.
        g.handle(b, ClientMsg::Exit);
        assert_eq!((g.cars[0].driver, g.riding(b)), (Some(a), None));
        drive(&mut g, a, 0, 0.0);
        g.handle(b, enter(0));
        g.leave(b);
        assert_eq!((g.cars[0].driver, g.cars[0].sim), (Some(a), Some(a)));
        assert!(g.cars[0].passengers.is_empty());
    }

    #[test]
    fn robar_deja_al_pasajero_y_la_explosion_mata_a_todos() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let c = g.join("Caro", "cat").unwrap();
        let (x, z) = (g.cars[0].pose[0], g.cars[0].pose[2]);
        for id in [a, b, c] {
            put(&mut g, id, x + 1.5, z);
        }
        g.handle(a, enter(0));
        g.handle(b, enter(0));
        g.handle(c, steal(0));
        assert_eq!(
            (g.cars[0].driver, &g.cars[0].passengers),
            (Some(c), &vec![b])
        );
        assert_eq!(g.riding(a), None);
        put(&mut g, a, 50.0, -40.0);
        g.explode(0);
        assert!(!g.players[&b].alive() && !g.players[&c].alive() && g.players[&a].alive());
        assert_eq!(g.cars[0].occupants().count(), 0);
    }

    #[test]
    fn atropellar_rapido_mata() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let (x, z) = (g.cars[0].pose[0], g.cars[0].pose[2]);
        put(&mut g, a, x, z);
        g.handle(a, enter(0));
        put(&mut g, b, x + 0.5, z);
        drive(&mut g, a, 0, 12.0);
        run(&mut g, 0.05);
        assert_eq!(g.players[&b].lost, ALL_PARTS);
        assert_eq!(
            sent(
                &g,
                |m| matches!(m, ServerMsg::Died { id, by: Some(k), how: How::Car, .. } if *id == b && *k == a)
            ),
            1
        );
    }

    #[test]
    fn un_auto_destruido_arde_explota_mata_y_vuelve() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let (x, z) = (g.cars[0].pose[0], g.cars[0].pose[2]);
        put(&mut g, a, x, z);
        g.handle(a, enter(0));
        let hit = g.impact(0, x, z, 1.0, 0.0, 400.0, 0.3, 0.1, false);
        g.hit_car(0, hit, Some(b));
        run(&mut g, 5.6);
        assert_eq!(sent(&g, |m| matches!(m, ServerMsg::Boom { car: 0 })), 1);
        assert_eq!(
            sent(
                &g,
                |m| matches!(m, ServerMsg::Died { id, by: Some(k), how: How::Boom, .. } if *id == a && *k == b)
            ),
            1
        );
        run(&mut g, 20.1);
        assert!(!g.cars[0].exploded && g.cars[0].hp > 0.0);
    }

    #[test]
    fn los_choques_solo_los_informa_quien_simula_el_auto() {
        let mut g = game();
        let (a, b) = two(&mut g);
        let hp = g.cars[0].hp;
        let hit = g.impact(0, 0.0, 0.0, 1.0, 0.0, 90.0, 0.3, 0.1, true);
        g.handle(b, ClientMsg::Impact { car: 0, hit });
        assert_eq!(g.cars[0].hp, hp);
        g.cars[0].sim = Some(a);
        g.handle(a, ClientMsg::Impact { car: 0, hit });
        assert!(
            g.cars[0].hp < hp && g.cars[0].hp > hp - 100.0,
            "{}",
            g.cars[0].hp
        );
        g.handle(a, ClientMsg::Impact { car: 999, hit });
        g.handle(a, enter(999));
        g.handle(a, ClientMsg::Claim { car: 999 });
    }
}
