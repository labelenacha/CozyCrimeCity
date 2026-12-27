import { expect, test } from 'vitest';
import { DISMEMBER, FIRE, PLAYER_ATTACK, RUN_OVER } from '../../src/data/combat';
import { COZY_WORLD, COZY_WORLD_PICKUPS, COZY_WORLD_VEHICLES, KATANA_SPOTS } from '../../src/data/maps/cozy-world';
import { CHARACTERS, ONLINE, SPAWN_CELLS } from '../../src/data/online';
import { SPECIES } from '../../src/data/npcs';
import { VEHICLES } from '../../src/data/vehicles';
import { ZONES } from '../../src/net/protocol';
import { PICKUP, SLASH_ARC_DEG, WEAPONS } from '../../src/data/weapons';
import { BREAKABLE_PIECE_IDS } from '../../src/systems/breakable-lamps';
import { VEHICLE_DAMAGE, maxHpForVehicle } from '../../src/systems/vehicle-damage';
import { pieceColliders, seaColliders, slabColliders } from '../../src/world/city/colliders';
import { layoutCity } from '../../src/world/city/layout';
import { cellCenter, kindAt, mapBounds, parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { computeSeaProfile } from '../../src/world/city/sea';
import { WalkGraph } from '../../src/world/city/walk';

const grid = parseMap(COZY_WORLD);

test('los jugadores aparecen sobre la calle', () => {
  for (const [col, row] of SPAWN_CELLS) expect(kindAt(grid, col, row), `${col},${row}`).toBe('road');
});

/** El servidor en Rust no lee TypeScript: usa esta copia. Se regenera con `pnpm run server:data`. */
test('server/world.json está al día con src/data', async () => {
  const layout = layoutCity(grid);
  const round = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
  const boxes = [...slabColliders(grid), ...pieceColliders(layout, BREAKABLE_PIECE_IDS), ...seaColliders(grid, computeSeaProfile(grid))]
    // Una bala vuela a más de 0,6 m del piso: lo más bajo no la frena nunca.
    .filter((b) => b.center.y + Math.hypot(b.halfExtents.x, b.halfExtents.y, b.halfExtents.z) > 0.3 && b.center.y + b.halfExtents.y > 0.3)
    .map((b) =>
      [b.center.x, b.center.y, b.center.z, b.halfExtents.x, b.halfExtents.y, b.halfExtents.z, b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w].map(round),
    );
  const pickup = (s: (typeof COZY_WORLD_PICKUPS)[number]) => {
    const c = cellCenter(grid, s.col, s.row);
    return { x: c.x, z: c.z, ammo_only: s.kind === 'ammo', weapon: s.weapon, amount: s.amount, respawn: s.respawn ?? PICKUP.respawn };
  };
  // Senderos de los peatones: solo lo que se alcanza caminando desde la primera calle.
  const walk = new WalkGraph(grid, buildNavGraph(grid));
  const start = cellCenter(grid, ...SPAWN_CELLS[0]!);
  const from = walk.nearest(start.x, start.z).id;
  const ids = walk.walkableIds().filter((id) => walk.path(from, id));
  expect(ids.length).toBeGreaterThan(walk.walkableIds().length * 0.8);
  const world = {
    rules: {
      ...ONLINE,
      characters: CHARACTERS.map((c) => c.id),
      npcSpecies: SPECIES.map((s) => s.id),
      pickupRadius: PICKUP.radius,
      punchReach: PLAYER_ATTACK.reach,
      punchArc: PLAYER_ATTACK.arcDeg,
      punchCooldown: PLAYER_ATTACK.cooldown,
      slashArc: SLASH_ARC_DEG,
      fireTime: FIRE.patchTime,
      burnTime: FIRE.burnTime,
      burnDps: FIRE.burnDps,
      fireCarDamage: FIRE.vehicleDamage,
      carBurnRatio: VEHICLE_DAMAGE.burningRatio,
      carBurnTime: VEHICLE_DAMAGE.burnDuration,
      blastLethal: VEHICLE_DAMAGE.explosion.playerLethalRadius,
      blastRadius: VEHICLE_DAMAGE.explosion.playerBlastRadius,
      carBlastRadius: VEHICLE_DAMAGE.explosion.vehicleRadius,
      carBlastDamage: VEHICLE_DAMAGE.explosion.vehicleMaxBlastDamage,
      zoneWeight: ZONES.map((z) => DISMEMBER.zoneWeight[z]),
      tearHits: DISMEMBER.minHits,
      explosiveParts: DISMEMBER.explosiveParts,
      shatterSpeed: RUN_OVER.shatterSpeed,
    },
    bounds: [mapBounds(grid).halfX, mapBounds(grid).halfZ],
    weapons: Object.fromEntries(
      Object.values(WEAPONS).map((w) => [
        w.id,
        {
          kind: w.kind,
          interval: w.fireInterval,
          range: w.range,
          speed: w.speed,
          magazine: w.magazine,
          reserve: w.startReserve,
          max_reserve: w.maxReserve,
          damage: w.damage,
          burst: w.burstRadius,
          radius: w.projectileRadius,
        },
      ]),
    ),
    spawns: SPAWN_CELLS.map(([col, row]) => cellCenter(grid, col, row)).map((c) => [c.x, 0, c.z]),
    pickups: COZY_WORLD_PICKUPS.map(pickup),
    katana_spots: KATANA_SPOTS.map(pickup),
    cars: COZY_WORLD_VEHICLES.map((d) => {
      const s = VEHICLES[d.kind];
      return { x: d.x, y: s.groundClearance + s.height / 2, z: d.z, yaw: d.yaw, half_length: s.length / 2, half_width: s.width / 2, seats: s.seats, hp: maxHpForVehicle(d.kind) };
    }),
    walk: ids.map((id) => {
      const n = walk.nodes.get(id)!;
      const links = n.links.filter((l) => ids.includes(l.to)).map((l) => [ids.indexOf(l.to), l.crosswalk]);
      return { p: [n.x, n.y, n.z].map(round), links };
    }),
    boxes,
  };
  const body = Object.entries(world)
    .map(([k, v]) => (Array.isArray(v) ? `"${k}": [\n${v.map((o) => JSON.stringify(o)).join(',\n')}\n]` : `"${k}": ${JSON.stringify(v)}`))
    .join(',\n');
  await expect(`{\n${body}\n}\n`).toMatchFileSnapshot('../../server/world.json');
});
