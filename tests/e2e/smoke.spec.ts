import { expect, test, type Page } from '@playwright/test';
import { COZY_WORLD } from '../../src/data/maps/cozy-world';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  // Esperar a que el gatito esté apoyado en el suelo.
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
}

const position = (page: Page) => page.evaluate(() => window.__ccc!.playerPosition());
const spawn = (page: Page) => page.evaluate(() => window.__ccc!.spawn());

/** Primer cruce (o T) del barrio, calculado con la misma lógica que usa el juego. */
function firstCrossing(): { x: number; z: number } {
  const inst = layoutCity(parseMap(COZY_WORLD)).instances.find(
    (i) => i.piece === 'road_cross' || i.piece === 'road_tee',
  );
  if (!inst) throw new Error('El barrio no tiene cruces');
  return { x: inst.x, z: inst.z };
}

test('la pantalla de inicio muestra CozyCrimeCity, el trío 3D armado y entra al juego al pulsar Jugar', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'title');
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('.start-title')).toHaveText('CozyCrimeCity');
  await expect(page.locator('.start-stage-canvas')).toBeVisible();
  await expect(page.locator('.hotline-hud')).toBeHidden();

  // El escenario 3D con los personajes queda debajo de las letras del título.
  const titleBox = await page.locator('.start-title').boundingBox();
  const stageBox = await page.locator('.start-stage-canvas').boundingBox();
  expect(titleBox).not.toBeNull();
  expect(stageBox).not.toBeNull();
  expect(stageBox!.y + stageBox!.height * 0.5).toBeGreaterThan(titleBox!.y + titleBox!.height);

  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect(page.locator('#start-screen')).toHaveCount(0);
  await expect(page.locator('.hotline-hud')).toBeVisible();
});

test('la maqueta carga, dibuja y simula sin errores', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await ready(page);
  await expect(page.locator('#app canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__ccc?.steps() ?? 0)).toBeGreaterThan(30);
  const p = await position(page);
  const s = await spawn(page);
  expect(s.y).toBeCloseTo(0.15, 2);
  expect(p.y).toBeCloseTo(s.y, 1);
  expect(errors).toEqual([]);
});

test('el barrio se dibuja instanciado y con pocas draw calls', async ({ page }) => {
  await ready(page);
  const stats = await page.evaluate(() => window.__ccc!.cityStats());
  expect(stats.instances).toBeGreaterThan(64);
  expect(stats.meshes).toBeGreaterThan(0);
  // Total del mapa (con la base, 180 m de costa en tramos); lo que se dibuja por cuadro se limita abajo.
  expect(stats.meshes).toBeLessThan(100);
  await expect.poll(() => page.evaluate(() => window.__ccc!.drawCalls())).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__ccc!.drawCalls())).toBeLessThan(100);
});

test('al caer fuera de la maqueta reaparece en el spawn', async ({ page }) => {
  await ready(page);
  const s = await spawn(page);
  await page.evaluate(() => window.__ccc!.teleport(0, -20, 0));
  await expect
    .poll(
      async () => {
        const p = await position(page);
        return Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      },
      { timeout: 2000 },
    )
    .toBeLessThan(0.3);
});

test('el gato carga con sus clips de animación', async ({ page }) => {
  await ready(page);
  const clips = await page.evaluate(() => window.__ccc!.clips().sort());
  expect(clips).toEqual(['fall', 'idle', 'jump', 'land', 'run', 'walk']);
  expect(await page.evaluate(() => window.__ccc!.clip())).toBe('idle');
});

test.describe('escritorio', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo teclado');

  test('el teclado mueve al gatito en dirección relativa a la cámara', async ({ page }) => {
    await ready(page);
    const start = await position(page);
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(600);
    await page.keyboard.up('KeyD');
    const end = await position(page);
    expect(await page.evaluate(() => window.__ccc!.clip())).not.toBe('jump');
    // "Derecha" en pantalla isométrica = +X y -Z en el mundo.
    expect(end.x - start.x).toBeGreaterThan(0.5);
    expect(end.z - start.z).toBeLessThan(-0.5);
  });

  test('correr es más rápido que caminar', async ({ page }) => {
    await ready(page);
    const run = async (shift: boolean) => {
      await page.evaluate(() => {
        const s = window.__ccc!.spawn();
        window.__ccc!.teleport(s.x, s.y, s.z);
      });
      await page.waitForTimeout(200);
      const a = await position(page);
      if (shift) await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('KeyS');
      await page.waitForTimeout(500);
      await page.keyboard.up('KeyS');
      if (shift) await page.keyboard.up('ShiftLeft');
      const b = await position(page);
      return Math.hypot(b.x - a.x, b.z - a.z);
    };
    const walk = await run(false);
    const sprint = await run(true);
    expect(sprint).toBeGreaterThan(walk * 1.3);
  });

  test('saltar eleva al gatito y vuelve al suelo', async ({ page }) => {
    await ready(page);
    await page.keyboard.down('Space');
    await expect.poll(() => position(page).then((p) => p.y), { timeout: 2000 }).toBeGreaterThan(0.6);
    await page.keyboard.up('Space');
    await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  });

  test('sube la escalera hasta la terraza', async ({ page }) => {
    await ready(page);
    await page.evaluate(() => {
      const l = window.__ccc!.landmark('playground');
      window.__ccc!.teleport(l.x, l.y, l.z);
    });
    await page.waitForTimeout(200);
    // W + D = hacia -Z en el mundo (la escalera sube hacia -Z). Se registra la altura máxima en la página (la terraza es corta).
    const maxY = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let max = -Infinity;
          const end = performance.now() + 2500;
          const tick = () => {
            max = Math.max(max, window.__ccc!.playerPosition().y);
            if (performance.now() < end) requestAnimationFrame(tick);
            else resolve(max);
          };
          tick();
        }),
    );
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    expect(await maxY).toBeGreaterThan(1.1);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
  });

  test('cruza la calzada en diagonal sin trabarse en los cordones', async ({ page }) => {
    await ready(page);
    // Esquina SO de vereda del cruce; D = +X y -Z en el mundo: diagonal hacia la esquina NE,
    // bajando el cordón (0,15 m) a la calzada y subiéndolo del otro lado en ángulo de 45°.
    // El cordón de subida queda a ~6,8 m; 2,6 s caminando (~8,9 m) lo pasan con margen.
    const c = firstCrossing();
    const corner = 3 - 0.4;
    await page.evaluate(([x, z]) => window.__ccc!.teleport(x, 0.15, z), [c.x - corner, c.z + corner] as const);
    await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
    const start = await position(page);
    // Se muestrea el estado en la página por pasos de simulación (160 pasos = 2,67 s de juego)
    // para que el recorrido no dependa del FPS de software WebGL en CI.
    const maxFall = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const targetSteps = window.__ccc!.steps() + 160;
          const deadline = performance.now() + 15_000;
          let maxSteps = 0;
          let fallStart: number | null = null;
          const tick = () => {
            const cur = window.__ccc!.steps();
            if (window.__ccc!.playerState().anim === 'fall') {
              fallStart ??= cur;
              maxSteps = Math.max(maxSteps, cur - fallStart);
            } else fallStart = null;
            if (cur < targetSteps && performance.now() < deadline) requestAnimationFrame(tick);
            else resolve(maxSteps / 60);
          };
          tick();
        }),
    );
    await page.keyboard.down('KeyD');
    const fall = await maxFall;
    await page.keyboard.up('KeyD');
    const end = await position(page);
    expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThan(4);
    expect(fall).toBeLessThan(0.3);
    // Subió el cordón del otro lado: terminó sobre la vereda, más allá de la esquina de la calzada.
    expect(end.y).toBeCloseTo(0.15, 1);
    expect(end.x).toBeGreaterThan(c.x + 2.2);
    expect(end.z).toBeLessThan(c.z - 2.2);
  });

  test('sube a un auto estacionado, acelera, aleja la cámara y baja', async ({ page }) => {
    await ready(page);
    const car = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'compact-plaza-s')!);
    expect(car).toBeTruthy();

    await page.evaluate(([x, z]) => window.__ccc!.teleport(x, 0.05, z - 1.4), [car.x, car.z] as const);
    await page.waitForTimeout(150);
    await page.keyboard.press('KeyE');

    await expect.poll(() => page.evaluate(() => window.__ccc!.driving()?.vehicleId ?? null)).toBe('compact-plaza-s');
    // La cámara se aleja al conducir.
    await expect.poll(() => page.evaluate(() => window.__ccc!.cameraViewHeight()), { timeout: 2000 }).toBeGreaterThan(10.5);

    const start = await position(page);
    await page.keyboard.down('KeyW');
    await expect
      .poll(
        async () => {
          const p = await position(page);
          return Math.hypot(p.x - start.x, p.z - start.z);
        },
        { timeout: 5000 },
      )
      .toBeGreaterThan(2.0);
    await page.keyboard.up('KeyW');

    await page.keyboard.press('KeyE');
    await expect.poll(() => page.evaluate(() => window.__ccc!.driving())).toBeNull();
    await expect.poll(() => page.evaluate(() => window.__ccc!.cameraViewHeight()), { timeout: 2500 }).toBeLessThan(10.0);
  });

  test('roba un auto ocupado y saca al conductor animalito', async ({ page }) => {
    await ready(page);
    const occ = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.occupiedBy === 'npc')!);
    expect(occ).toBeTruthy();

    await page.evaluate(([x, z]) => window.__ccc!.teleport(x, 0.05, z + 1.4), [occ.x, occ.z] as const);
    await page.waitForTimeout(150);
    await page.keyboard.press('KeyE');

    await expect.poll(() => page.evaluate(() => window.__ccc!.driving()?.vehicleId ?? null)).toBe(occ.id);
    // El que cae a la calle es el mismo NPC que manejaba.
    const owner = await page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.stolenCar === id)?.id, occ.id);
    expect(owner).toBe(occ.driver);

    // Con el auto quieto, el dueño vuelve, baja al gatito y le pega.
    await expect.poll(() => page.evaluate(() => window.__ccc!.driving()), { timeout: 10_000 }).toBeNull();
    await expect
      .poll(() => page.evaluate((id) => window.__ccc!.incidents().some((i) => i.actor === id && (i.type === 'player_hit' || i.type === 'shot_fired')), owner), { timeout: 10_000 })
      .toBe(true);
  });
});

test.describe('móvil', () => {
  test.skip(({ isMobile }) => !isMobile, 'Solo táctil');

  test('muestra el joystick y los botones', async ({ page }) => {
    await ready(page);
    await expect(page.locator('.touch-controls')).toBeVisible();
    await expect(page.locator('.btn-jump')).toBeVisible();
  });

  test('el joystick virtual mueve al gatito', async ({ page }) => {
    await ready(page);
    const start = await position(page);
    const vp = page.viewportSize()!;
    const x = vp.width * 0.2;
    const y = vp.height * 0.6;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 60, { steps: 4 });
    await page.waitForTimeout(600);
    await page.mouse.up();
    const end = await position(page);
    // "Arriba" en pantalla = -X y -Z en el mundo.
    expect(end.x - start.x).toBeLessThan(-0.5);
    expect(end.z - start.z).toBeLessThan(-0.5);
  });

  test('el stick a medias camina y a fondo corre', async ({ page }) => {
    await ready(page);
    const vp = page.viewportSize()!;
    const x = vp.width * 0.2;
    const y = vp.height * 0.6;
    const anim = () => page.evaluate(() => window.__ccc!.playerState().anim);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 30);
    await expect.poll(anim).toBe('walk');
    await page.waitForTimeout(300);
    expect(await anim()).toBe('walk');
    await page.mouse.move(x, y - 60);
    await expect.poll(anim).toBe('run');
    await page.mouse.up();
    await expect.poll(anim).toBe('idle');
  });

  test('el botón Saltar hace saltar', async ({ page }) => {
    await ready(page);
    const btn = page.locator('.btn-jump');
    const box = (await btn.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(() => position(page).then((p) => p.y), { timeout: 2000 }).toBeGreaterThan(0.6);
    await page.mouse.up();
  });

  test('muestra controles táctiles de conducción al subir a un vehículo', async ({ page }) => {
    await ready(page);
    const scooter = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'scooter-plaza-w')!);
    await page.evaluate(([x, z]) => window.__ccc!.teleport(x + 1.2, 0.05, z), [scooter.x, scooter.z] as const);
    await page.waitForTimeout(150);

    const actionBtn = page.locator('.touch-buttons:not(.driving-buttons) .btn-action');
    const box = (await actionBtn.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect.poll(() => page.evaluate(() => window.__ccc!.driving()?.vehicleId ?? null)).toBe('scooter-plaza-w');
    await expect(page.locator('.btn-accel')).toBeVisible();
    await expect(page.locator('.btn-brake')).toBeVisible();

    const start = await position(page);
    const accel = (await page.locator('.btn-accel').boundingBox())!;
    await page.mouse.move(accel.x + accel.width / 2, accel.y + accel.height / 2);
    await page.mouse.down();
    await expect
      .poll(
        async () => {
          const p = await position(page);
          return Math.hypot(p.x - start.x, p.z - start.z);
        },
        { timeout: 5000 },
      )
      .toBeGreaterThan(1.5);
    await page.mouse.up();
  });
});
