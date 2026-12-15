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

const shotAt = (page: Page, id: string) =>
  page.evaluate((id) => window.__ccc!.incidents().find((i) => i.type === 'npc_shot' && i.target === id) ?? null, id);

test('disparar burbujas a un peatón lo envuelve', async ({ page }) => {
  await ready(page);
  await expect(async () => {
    const id = await aimAtPedestrian(page);
    await page.keyboard.press('KeyK');
    await expect.poll(() => shotAt(page, id), { timeout: 1500 }).not.toBeNull();
    expect((await shotAt(page, id))!.detail).toBe('bubble');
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
