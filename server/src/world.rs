//! Datos del mundo, exportados desde `src/data` a `world.json` (`pnpm run server:data`), y rayos contra los edificios.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type V3 = [f32; 3];

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Weapon {
    Pistol,
    Ak47,
    Bazooka,
    Molotov,
    Katana,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Gun,
    Thrown,
    Melee,
}

#[derive(Deserialize)]
pub struct WeaponDef {
    pub kind: Kind,
    pub interval: f32,
    pub range: f32,
    pub speed: f32,
    pub magazine: u32,
    pub reserve: u32,
    pub max_reserve: u32,
    pub damage: f32,
    pub burst: f32,
    pub radius: f32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rules {
    pub max_players: usize,
    pub name_max: usize,
    pub characters: Vec<String>,
    pub max_hp: f32,
    pub punch_damage: [f32; 2],
    pub punch_reach: f32,
    pub punch_arc: f32,
    pub punch_cooldown: f32,
    pub slash_arc: f32,
    pub run_over: Vec<[f32; 2]>,
    pub respawn_time: f32,
    pub car_respawn: f32,
    pub steal_speed: f32,
    pub claim_radius: f32,
    pub pickup_radius: f32,
    pub fire_time: f32,
    pub burn_time: f32,
    pub burn_dps: f32,
    pub fire_car_damage: f32,
    pub car_burn_ratio: f32,
    pub car_burn_time: f32,
    pub blast_lethal: f32,
    pub blast_radius: f32,
    pub blast_damage: f32,
    pub car_blast_radius: f32,
    pub car_blast_damage: f32,
    pub npcs: usize,
    pub npc_species: Vec<String>,
    pub npc_walk_speed: f32,
    pub npc_run_speed: f32,
    pub npc_scare_radius: f32,
    pub npc_flee_time: f32,
    /// Desmembramiento: peso de cada zona del cuerpo, en el orden de `ZONES` de `protocol.ts`.
    pub zone_weight: [f32; 6],
    pub tear_hits: u32,
    pub explosive_parts: usize,
    pub shatter_speed: f32,
}

#[derive(Clone, Deserialize)]
pub struct PickupSpot {
    pub x: f32,
    pub z: f32,
    pub ammo_only: bool,
    pub weapon: Weapon,
    pub amount: u32,
    pub respawn: f32,
}

#[derive(Deserialize)]
pub struct CarDef {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub half_length: f32,
    pub half_width: f32,
    /// Lugares, contando al conductor.
    pub seats: usize,
    pub hp: f32,
}

/// Punto de los senderos de peatones, con sus vecinos: (índice, es cruce peatonal).
#[derive(Deserialize)]
pub struct WalkNode {
    pub p: V3,
    pub links: Vec<(usize, bool)>,
}

#[derive(Deserialize)]
pub struct World {
    pub rules: Rules,
    /// Mitades del mapa en X y Z.
    pub bounds: [f32; 2],
    pub weapons: BTreeMap<Weapon, WeaponDef>,
    pub spawns: Vec<V3>,
    pub pickups: Vec<PickupSpot>,
    pub katana_spots: Vec<PickupSpot>,
    pub cars: Vec<CarDef>,
    pub walk: Vec<WalkNode>,
    /// Cajas fijas: centro (3), mitades (3) y rotación como cuaternión (4).
    pub boxes: Vec<[f32; 10]>,
}

impl World {
    pub fn load() -> Self {
        serde_json::from_str(include_str!("../world.json"))
            .expect("world.json inválido: corre `pnpm run server:data`")
    }

    /// Distancia hasta el primer edificio desde `o` en la dirección horizontal unitaria (dx, dz), hasta `len`.
    pub fn raycast(&self, o: V3, dx: f32, dz: f32, len: f32) -> Option<f32> {
        self.boxes
            .iter()
            .filter_map(|b| ray_box(b, o, [dx, 0.0, dz], len))
            .min_by(f32::total_cmp)
    }
}

fn ray_box(b: &[f32; 10], o: V3, d: V3, len: f32) -> Option<f32> {
    let inv = [-b[6], -b[7], -b[8], b[9]];
    let o = rotate(inv, [o[0] - b[0], o[1] - b[1], o[2] - b[2]]);
    let d = rotate(inv, d);
    slabs(
        &[(o[0], d[0], b[3]), (o[1], d[1], b[4]), (o[2], d[2], b[5])],
        len,
    )
}

/// Entrada de un rayo en una caja centrada en el origen; cada eje es (origen, dirección, mitad).
pub fn slabs(axes: &[(f32, f32, f32)], len: f32) -> Option<f32> {
    let (mut t0, mut t1) = (0.0f32, len);
    for &(o, d, h) in axes {
        if d.abs() < 1e-6 {
            if o.abs() > h {
                return None;
            }
            continue;
        }
        let (a, b) = ((-h - o) / d, (h - o) / d);
        t0 = t0.max(a.min(b));
        t1 = t1.min(a.max(b));
        if t0 > t1 {
            return None;
        }
    }
    Some(t0)
}

fn rotate(q: [f32; 4], v: V3) -> V3 {
    // v + 2w(q×v) + 2q×(q×v)
    let c = |a: V3, b: V3| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let u = [q[0], q[1], q[2]];
    let t = c(u, v).map(|n| n * 2.0);
    let s = c(u, t);
    [0, 1, 2].map(|i| v[i] + q[3] * t[i] + s[i])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_rayo_respeta_la_rotacion_y_el_alcance() {
        let s = std::f32::consts::FRAC_1_SQRT_2;
        // Muro de 4 × 1 m girado 90° en Y: queda largo en Z.
        let wall = [5.0, 1.0, 0.0, 2.0, 1.0, 0.5, 0.0, s, 0.0, s];
        let hit = ray_box(&wall, [0.0, 0.6, 1.5], [1.0, 0.0, 0.0], 10.0).unwrap();
        assert!((hit - 4.5).abs() < 1e-4, "{hit}");
        assert!(ray_box(&wall, [0.0, 0.6, 1.5], [1.0, 0.0, 0.0], 4.0).is_none());
        assert!(ray_box(&wall, [0.0, 2.6, 1.5], [1.0, 0.0, 0.0], 10.0).is_none());
    }

    #[test]
    fn el_mundo_exportado_carga() {
        let w = World::load();
        assert_eq!(w.weapons.len(), 5);
        assert!(w.boxes.len() > 100 && w.spawns.len() >= 4 && !w.cars.is_empty());
        assert!(w.walk.iter().all(|n| !n.links.is_empty()));
    }
}
