import { describe, expect, it } from 'vitest';
import { CURB } from '../../src/data/city-pieces';
import { COZY_WORLD } from '../../src/data/maps/cozy-world';
import { greyboxParts } from '../../src/render/city-greybox';
import { BEACH_BALL_RADIUS, BeachVolleyballSystem } from '../../src/systems/beach-volleyball';
import { PedestrianSystem, TOWEL_HEIGHT, type PedContext } from '../../src/systems/pedestrians';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph, benchesFromLayout, towelsFromLayout, volleyballCourtsFromLayout } from '../../src/world/city/walk';

const grid = parseMap(COZY_WORLD);
const layout = layoutCity(grid);
const nav = buildNavGraph(grid);
const walk = new WalkGraph(grid, nav);
const benches = benchesFromLayout(layout, walk);
const towels = towelsFromLayout(layout, walk);
const courts = volleyballCourtsFromLayout(layout, walk);
const DT = 1 / 60;

function makeCtx(over: Partial<PedContext> = {}): PedContext {
  return {
    time: 0,
    player: { x: 0, z: -40, onFoot: true, speed: 0 },
    vehicles: [],
    canCross: () => true,
    emit: () => {},
    ...over,
  };
}

describe('Actividades de playa (tomar sol en toallas y vóley playa)', () => {
  it('genera canchas de vóley playa y toallas caminables en la playa de COZY_WORLD', () => {
    expect(towels.length).toBeGreaterThan(5);
    expect(courts.length).toBe(2);
    expect(greyboxParts('beach_volleyball_net').length).toBeGreaterThan(0);
    for (const c of courts) {
      expect(walk.walkable(c.node)).toBe(true);
      expect(c.slots).toHaveLength(4);
      expect(c.slots.filter((s) => s.side === -1)).toHaveLength(2);
      expect(c.slots.filter((s) => s.side === 1)).toHaveLength(2);
    }
    for (const tw of towels) {
      expect(walk.walkable(tw.node)).toBe(true);
    }
  });

  it('los NPCs en la playa caminan a las toallas, se acuestan a tomar sol sin duplicarse y se levantan al ser golpeados', () => {
    const rng = mulberry32(11);
    const peds = new PedestrianSystem(walk, benches, rng, towels, courts);
    const court = courts[0]!;
    peds.spawnAround(court.x, court.z, 18, 0, 26);

    const sunbathers = new Set<string>();
    let sunbathePedId: string | null = null;
    let sunbatheTowel = -1;

    for (let t = 0; t < 35 * 60; t++) {
      peds.step(DT, makeCtx({ time: t * DT }));
      const activeTowels: number[] = [];
      for (const p of peds.peds) {
        if (p.activity === 'sunbathe') {
          sunbathers.add(p.id);
          activeTowels.push(p.towel);
          expect(peds.anim(p)).toBe('sunbathe');
          expect(p.y).toBeCloseTo(CURB + TOWEL_HEIGHT, 3);
          if (!sunbathePedId) {
            sunbathePedId = p.id;
            sunbatheTowel = p.towel;
          }
        }
      }
      // Nunca dos NPCs acostados en la misma toalla.
      expect(new Set(activeTowels).size).toBe(activeTowels.length);
    }

    expect(sunbathers.size).toBeGreaterThan(0);
    expect(sunbathePedId).not.toBeNull();

    // Si golpean a un NPC que está tomando sol, se levanta y libera la toalla.
    const currentSunbather = peds.peds.find((p) => p.activity === 'sunbathe');
    if (currentSunbather) {
      const twIdx = currentSunbather.towel;
      expect(peds.isTowelFree(twIdx)).toBe(false);
      peds.hit(currentSunbather.id, currentSunbather.x - 1, currentSunbather.z, 1, { time: 40, emit: () => {} });
      expect(currentSunbather.activity).not.toBe('sunbathe');
      expect(peds.isTowelFree(twIdx)).toBe(true);
    } else {
      expect(sunbatheTowel).toBeGreaterThanOrEqual(0);
    }
  });

  it('los NPCs juegan vóley playa pasándose la pelota en arco sobre la red con saltitos', () => {
    const rng = mulberry32(23);
    const peds = new PedestrianSystem(walk, benches, rng, towels, courts);
    const volley = new BeachVolleyballSystem(courts, towels, rng);
    const court = courts[0]!;
    peds.spawnAround(court.x, court.z, 16, 0, 22);

    let maxBallY = 0;
    let sawVolleyHit = false;
    let maxRally = 0;
    let sawLeft = false;
    let sawRight = false;

    for (let t = 0; t < 40 * 60; t++) {
      peds.step(DT, makeCtx({ time: t * DT }));
      volley.step(DT, {
        player: { x: 0, z: -40, onFoot: true, speed: 0 },
        vehicles: [],
        players: peds.activeVolleyballPlayers(),
        onNpcHit: (id) => peds.triggerVolleyHit(id),
        onAimTarget: (id, x, z) => peds.setVolleyAim(id, x, z),
      });

      const courtBall = volley.balls[0]!;
      if (courtBall.y > maxBallY) maxBallY = courtBall.y;
      if (courtBall.rallyCount > maxRally) maxRally = courtBall.rallyCount;
      if (courtBall.state === 'rally') {
        if (courtBall.x < court.x - 0.5) sawLeft = true;
        if (courtBall.x > court.x + 0.5) sawRight = true;
      }
      for (const p of peds.peds) {
        if (peds.anim(p) === 'volleyball_hit') sawVolleyHit = true;
      }
    }

    // La pelota superó la altura de la red (~1.65 m sobre CURB), cruzó ambos lados y hubo varios golpes.
    expect(maxBallY).toBeGreaterThan(CURB + 2.0);
    expect(maxRally).toBeGreaterThanOrEqual(2);
    expect(sawLeft && sawRight).toBe(true);
    expect(sawVolleyHit).toBe(true);
  });

  it('el jugador puede patear y golpear la pelota de playa y esta rebota sobre la arena', () => {
    const volley = new BeachVolleyballSystem(courts, towels, mulberry32(5));
    expect(volley.balls.length).toBeGreaterThan(courts.length);
    const ball = volley.balls[volley.balls.length - 1]!;
    const startX = ball.x;

    // Golpe directo del jugador
    const kicked = volley.kickNear(ball.x - 0.6, ball.z, Math.PI / 2);
    expect(kicked).toBe(ball.id);
    expect(ball.state).toBe('loose');
    expect(ball.vy).toBeGreaterThan(2);

    let peakY = ball.y;
    for (let t = 0; t < 180; t++) {
      volley.step(DT, {
        player: { x: 0, z: -40, onFoot: true, speed: 0 },
        vehicles: [],
        players: [],
      });
      if (ball.y > peakY) peakY = ball.y;
      expect(ball.y).toBeGreaterThanOrEqual(CURB + BEACH_BALL_RADIUS - 1e-4);
    }

    expect(peakY).toBeGreaterThan(CURB + 1.0);
    expect(ball.x).toBeGreaterThan(startX + 1.5);
  });
});
