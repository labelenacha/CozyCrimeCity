import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);
}

/** Pone al gatito a 3 m de un peatón tranquilo, apuntándole, y devuelve su id. */
async function aimAtPedestrian(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ccc = window.__ccc!;
    const me = ccc.playerPosition();
    const p = ccc
      .pedestrians()
      .filter((o) => o.reaction === 'none')
      .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]!;
    ccc.placePedestrian(p.x, p.z);
    ccc.teleport(p.x - 3, p.y, p.z);
    ccc.aimAt(p.x, p.z);
    return p.id;
  });
}

/** El último disparo que alcanzó a `id` después del instante de juego `since`, o `null`. */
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

test('disparar burbujas a un peatón lo envuelve', async ({ page }) => {
  await ready(page);
  await expect(async () => {
    const id = await aimAtPedestrian(page);
    // Solo cuenta un disparo de este intento (no uno de un intento anterior al mismo peatón).
    const since = await lastTime(page);
    await page.keyboard.press('KeyK');
    await expect.poll(() => shotAt(page, id, since), { timeout: 1500 }).not.toBeNull();
    expect((await shotAt(page, id, since))!.detail).toBe('bubble');
    const reaction = await page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.id === id)?.reaction, id);
    expect(['bubbled', 'dizzy', 'knocked', 'shove']).toContain(reaction);
  }).toPass({ timeout: 15_000 });
});

test('cambiar al cañón y estallar confeti', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => window.__ccc!.giveWeapon('confetti'));
  await page.keyboard.press('KeyQ');
  await expect.poll(() => page.evaluate(() => window.__ccc!.weapons().current)).toBe('confetti');
  await page.evaluate(() => window.__ccc!.aimAt(null));
  await page.keyboard.press('KeyK');
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'shot_fired' && i.detail === 'confetti')))
    .toBe(true);
  expect((await page.evaluate(() => window.__ccc!.weapons())).ammo.confetti.mag).toBe(2);
});

test('la munición baja y se recarga sola', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => window.__ccc!.aimAt(null));
  const start = await page.evaluate(() => window.__ccc!.weapons().ammo.bubble);
  await page.keyboard.down('KeyK');
  // Al vaciar el cargador recarga sola: 12 tiros pasan de la reserva al cargador.
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.weapons().ammo.bubble.reserve), { timeout: 6000 })
    .toBe(start.reserve - start.mag);
  await page.keyboard.up('KeyK');
  const fired = await page.evaluate(() => window.__ccc!.incidents().filter((i) => i.type === 'shot_fired').length);
  expect(fired).toBeGreaterThanOrEqual(12);
});

test('pisar una cajita de munición la toma', async ({ page }) => {
  await ready(page);
  const box = await page.evaluate(() => window.__ccc!.pickups().find((p) => p.kind === 'ammo' && p.weapon === 'bubble')!);
  const before = await page.evaluate(() => window.__ccc!.weapons().ammo.bubble.reserve);
  await page.evaluate((b) => window.__ccc!.teleport(b.x, 0.5, b.z), box);
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'pickup_taken')), { timeout: 3000 })
    .toBe(true);
  expect(await page.evaluate(() => window.__ccc!.weapons().ammo.bubble.reserve)).toBeGreaterThan(before);
});

test('el confeti empuja a un auto estacionado', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => window.__ccc!.giveWeapon('confetti'));
  await page.keyboard.press('KeyQ');
  const car = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.occupiedBy === 'none' && v.speed < 0.1)!);
  const offsets: [number, number][] = [
    [3.2, 0],
    [-3.2, 0],
    [0, 3.2],
    [0, -3.2],
  ];
  let i = 0;
  await expect(async () => {
    const [dx, dz] = offsets[i++ % offsets.length]!;
    await page.evaluate(
      ({ c, dx, dz }) => {
        window.__ccc!.teleport(c.x + dx, 0.5, c.z + dz);
        window.__ccc!.aimAt(c.x, c.z);
      },
      { c: car, dx, dz },
    );
    await page.waitForTimeout(300);
    await page.keyboard.press('KeyK');
    await expect
      .poll(
        () => page.evaluate((id) => window.__ccc!.incidents().some((i) => i.type === 'vehicle_shot' && i.target === id), car.id),
        { timeout: 1500 },
      )
      .toBe(true);
  }).toPass({ timeout: 20_000 });
  await expect
    .poll(
      () =>
        page.evaluate((c) => {
          const now = window.__ccc!.vehicles().find((v) => v.id === c.id)!;
          return Math.hypot(now.x - c.x, now.z - c.z);
        }, car),
      { timeout: 2000 },
    )
    .toBeGreaterThan(0.1);
});

test('el HUD muestra el arma y baja la munición al disparar', async ({ page }) => {
  await ready(page);
  const hud = page.locator('.weapon-hud');
  await expect(hud).toHaveAttribute('data-weapon', 'bubble');
  await expect(hud).toHaveAttribute('data-ammo', '12 / 48');
  await page.evaluate(() => window.__ccc!.aimAt(null));
  await page.keyboard.press('KeyK');
  // Bajo carga un toque puede durar más que la cadencia: el HUD debe reflejar la munición real.
  await expect.poll(() => page.evaluate(() => window.__ccc!.weapons().ammo.bubble.mag)).toBeLessThan(12);
  const { mag, reserve } = await page.evaluate(() => window.__ccc!.weapons().ammo.bubble);
  await expect(hud).toHaveAttribute('data-ammo', `${mag} / ${reserve}`);
  await page.evaluate(() => window.__ccc!.giveWeapon('confetti'));
  await page.keyboard.press('KeyQ');
  await expect(hud).toHaveAttribute('data-weapon', 'confetti');
});

test('en el móvil, ¡Fiu! dispara y Cambiar cambia de arma', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo con controles táctiles');
  await ready(page);
  const fiu = page.locator('.touch-btn[data-action="shoot"]');
  const swap = page.locator('.touch-btn[data-action="switchWeapon"]');
  await expect(fiu).toBeVisible();
  await expect(swap).toBeVisible();
  await page.evaluate(() => window.__ccc!.aimAt(null));
  await fiu.tap();
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'shot_fired')))
    .toBe(true);
  await page.evaluate(() => window.__ccc!.giveWeapon('confetti'));
  await swap.tap();
  await expect.poll(() => page.evaluate(() => window.__ccc!.weapons().current)).toBe('confetti');
});
