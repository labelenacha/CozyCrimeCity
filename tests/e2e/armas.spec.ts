import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);
}

/** Pone al gatito en un tramo despejado de vereda a 3 m de un peatón quieto y le apunta; devuelve su id. */
async function aimAtPedestrian(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ccc = window.__ccc!;
    const sp = ccc.spawn();
    const tx = sp.x;
    const tz = sp.z + 3;
    const id = ccc.placePedestrian(tx, tz);
    if (!id) throw new Error('no había peatón tranquilo disponible');
    ccc.teleport(sp.x, sp.y, sp.z);
    ccc.aimAt(tx, tz);
    return id;
  });
}

const shotAt = (page: Page, id: string, since = -Infinity) =>
  page.evaluate(
    ({ id, since }) =>
      window.__ccc!
        .incidents()
        .filter((i) => i.type === 'npc_shot' && i.target === id && i.time > since)
        .at(-1) ?? null,
    { id, since },
  );
const lastTime = (page: Page) => page.evaluate(() => window.__ccc!.incidents().at(-1)?.time ?? -Infinity);

test('disparar la pistola a un peatón lo hiere y le baja la vida', async ({ page }) => {
  await ready(page);
  await expect(async () => {
    const id = await aimAtPedestrian(page);
    const since = await lastTime(page);
    await page.keyboard.press('KeyK');
    await expect.poll(() => shotAt(page, id, since), { timeout: 2000 }).not.toBeNull();
    expect((await shotAt(page, id, since))!.detail).toBe('pistol');
    const ped = await page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.id === id), id);
    expect(ped).toBeDefined();
    expect(ped!.wounded).toBe(true);
    expect(ped!.hp).toBeLessThan(ped!.maxHp);
  }).toPass({ timeout: 15_000 });
});

test('una ráfaga de pistola derriba a un peatón con npc_downed', async ({ page }) => {
  test.setTimeout(45_000);
  await ready(page);
  const id = await aimAtPedestrian(page);
  await page.keyboard.down('KeyK');
  try {
    // Plazo amplio: en CI el juego corre más lento que el reloj real.
    await expect
      .poll(
        () =>
          page.evaluate((id) => {
            const ccc = window.__ccc!;
            // Sin policía que aturda al gatito, y con la mira siguiendo al herido si huye.
            if (ccc.wanted().level > 0) ccc.setWanted(0);
            const ped = ccc.pedestrians().find((p) => p.id === id);
            if (ped) ccc.aimAt(ped.x, ped.z);
            return ccc.incidents().some((i) => i.type === 'npc_downed' && i.target === id);
          }, id),
        { timeout: 20_000, intervals: [100] },
      )
      .toBe(true);
  } finally {
    await page.keyboard.up('KeyK');
  }
  const ped = await page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.id === id), id);
  if (ped) {
    expect(ped.hp).toBe(0);
    expect(ped.reaction).toBe('downed');
  }
});

test('la munición de la pistola baja y se recarga sola al vaciar el cargador', async ({ page }) => {
  test.setTimeout(45_000);
  await ready(page);
  await page.evaluate(() => window.__ccc!.aimAt(null));
  const start = await page.evaluate(() => window.__ccc!.weapons().ammo.pistol);
  await page.keyboard.down('KeyK');
  try {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            // Evita que la policía arreste al gatito durante la ráfaga y reinicie la reserva.
            if (window.__ccc!.wanted().level > 0) window.__ccc!.setWanted(0);
            return window.__ccc!.weapons().ammo.pistol.reserve;
          }),
        { timeout: 30_000 },
      )
      .toBe(start.reserve - start.mag);
  } finally {
    await page.keyboard.up('KeyK');
  }
  const after = await page.evaluate(() => window.__ccc!.weapons().ammo.pistol);
  expect(after.mag).toBeGreaterThan(0);
  expect(after.reserve).toBe(start.reserve - start.mag);
});

test('pisar una cajita de munición suma balas de la pistola', async ({ page }) => {
  await ready(page);
  const box = await page.evaluate(() => window.__ccc!.pickups().find((p) => p.kind === 'ammo' && p.weapon === 'pistol')!);
  const before = await page.evaluate(() => window.__ccc!.weapons().ammo.pistol.reserve);
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), box);
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'pickup_taken')), { timeout: 3000 })
    .toBe(true);
  expect(await page.evaluate(() => window.__ccc!.weapons().ammo.pistol.reserve)).toBeGreaterThan(before);
});

test('el HUD muestra la pistola y baja la munición al disparar', async ({ page }) => {
  await ready(page);
  const hud = page.locator('.weapon-hud');
  await expect(hud).toHaveAttribute('data-weapon', 'pistol');
  await expect(hud).toHaveAttribute('data-ammo', '15 / 60');
  await page.evaluate(() => window.__ccc!.aimAt(null));
  await page.keyboard.press('KeyK');
  await expect.poll(() => page.evaluate(() => window.__ccc!.weapons().ammo.pistol.mag)).toBeLessThan(15);
  const { mag, reserve } = await page.evaluate(() => window.__ccc!.weapons().ammo.pistol);
  await expect(hud).toHaveAttribute('data-ammo', `${mag} / ${reserve}`);
});

test('en el móvil, tocar la derecha de la pantalla dispara hacia ahí', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo con controles táctiles');
  await ready(page);
  await page.evaluate(() => window.__ccc!.aimAt(null));
  const vp = page.viewportSize()!;
  await page.touchscreen.tap(vp.width * 0.7, vp.height * 0.5);
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'shot_fired' && i.detail === 'pistol')))
    .toBe(true);
  // "Derecha" en pantalla = +X y -Z en el mundo.
  const shot = await page.evaluate(() => window.__ccc!.incidents().find((i) => i.type === 'shot_fired' && i.actor === 'player')!);
  expect(shot.dirX).toBeGreaterThan(0.5);
  expect(shot.dirZ).toBeLessThan(-0.5);
});

test('en el móvil, arrastrar a la derecha dispara en esa dirección, también a la izquierda', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo con controles táctiles');
  await ready(page);
  await page.evaluate(() => window.__ccc!.aimAt(null));
  const vp = page.viewportSize()!;
  const [x, y] = [vp.width * 0.7, vp.height * 0.5];
  const shots = () => page.evaluate(() => window.__ccc!.incidents().filter((i) => i.type === 'shot_fired' && i.actor === 'player'));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 50, y, { steps: 4 });
  // Mantenerlo sigue disparando.
  await expect.poll(async () => (await shots()).length).toBeGreaterThan(1);
  await page.mouse.up();
  for (const s of await shots()) {
    expect(s.dirX).toBeLessThan(-0.5);
    expect(s.dirZ).toBeGreaterThan(0.5);
  }
});

test('recoger la bazuca la equipa sola, Q cambia entre armas y disparar derriba de un cohetazo', async ({ page }) => {
  await ready(page);
  const box = await page.evaluate(() => window.__ccc!.pickups().find((p) => p.kind === 'weapon' && p.weapon === 'bazooka')!);
  expect(box).toBeDefined();
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), box);
  const hud = page.locator('.weapon-hud');
  await expect(hud).toHaveAttribute('data-weapon', 'bazooka', { timeout: 3000 });
  await expect(hud).toHaveAttribute('data-ammo', '1 / 4');
  // Q alterna de vuelta a la pistola y nuevamente a la bazuca.
  await page.keyboard.press('KeyQ');
  await expect(hud).toHaveAttribute('data-weapon', 'pistol');
  await page.keyboard.press('KeyQ');
  await expect(hud).toHaveAttribute('data-weapon', 'bazooka');

  await expect(async () => {
    const id = await aimAtPedestrian(page);
    await page.keyboard.press('KeyK');
    await expect
      .poll(
        () => page.evaluate((id) => window.__ccc!.incidents().some((i) => i.type === 'npc_downed' && i.target === id && i.detail === 'bazooka'), id),
        { timeout: 3000 },
      )
      .toBe(true);
  }).toPass({ timeout: 15_000 });
});

test('el AK-47 sigue en el mapa y se recoge como arma', async ({ page }) => {
  await ready(page);
  const box = await page.evaluate(() => window.__ccc!.pickups().find((p) => p.kind === 'weapon' && p.weapon === 'ak47')!);
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), box);
  await expect(page.locator('.weapon-hud')).toHaveAttribute('data-weapon', 'ak47', { timeout: 3000 });
});

test('la molotov deja fuego y el alcanzado huye en llamas y queda quemado', async ({ page }) => {
  await ready(page);
  const box = await page.evaluate(() => window.__ccc!.pickups().find((p) => p.weapon === 'molotov')!);
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), box);
  await expect(page.locator('.weapon-hud')).toHaveAttribute('data-weapon', 'molotov', { timeout: 3000 });
  await page.evaluate(() => {
    const ccc = window.__ccc!;
    ccc.instantRestart();
    ccc.giveWeapon('molotov');
  });
  await page.keyboard.press('KeyQ');
  await expect(page.locator('.weapon-hud')).toHaveAttribute('data-weapon', 'molotov');
  const id = await aimAtPedestrian(page);
  await page.keyboard.press('KeyK');
  const ped = () => page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.id === id), id);
  await expect.poll(async () => (await ped())?.anim, { timeout: 4000 }).toBe('burning');
  expect(await page.evaluate(() => window.__ccc!.fires().length)).toBe(1);
  await expect.poll(async () => (await ped())?.burns ?? 0, { timeout: 4000 }).toBeGreaterThan(0.1);
  expect((await ped())!.hp).toBeLessThan(100);
});

test('hay una sola katana escondida y su tajo arranca una parte del cuerpo', async ({ page }) => {
  await ready(page);
  const boxes = await page.evaluate(() => window.__ccc!.pickups().filter((p) => p.weapon === 'katana'));
  expect(boxes).toHaveLength(1);
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), boxes[0]!);
  const hud = page.locator('.weapon-hud');
  await expect(hud).toHaveAttribute('data-weapon', 'katana', { timeout: 3000 });
  await expect(hud).toHaveAttribute('data-ammo', '∞');
  await expect(async () => {
    const id = await page.evaluate(() => {
      const ccc = window.__ccc!;
      const sp = ccc.spawn();
      ccc.teleport(sp.x, sp.y, sp.z);
      ccc.aimAt(sp.x, sp.z + 1.2);
      return ccc.placePedestrian(sp.x, sp.z + 1.2);
    });
    await page.keyboard.press('KeyK');
    await expect
      .poll(() => page.evaluate((id) => window.__ccc!.incidents().some((i) => i.type === 'npc_dismembered' && i.target === id), id), { timeout: 1500 })
      .toBe(true);
  }).toPass({ timeout: 15_000 });
});
