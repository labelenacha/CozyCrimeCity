import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
}

test('la ciudad está habitada: peatones que pasean y tráfico que circula', async ({ page }) => {
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(30);
  await expect.poll(() => page.evaluate(() => window.__ccc!.traffic().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);

  const peds0 = await page.evaluate(() => window.__ccc!.pedestrians());
  const cars0 = await page.evaluate(() => window.__ccc!.traffic());
  // Avanzan (independiente de los FPS del runner: se espera hasta que se hayan movido).
  await expect
    .poll(
      async () => {
        const cars = await page.evaluate(() => window.__ccc!.traffic());
        return cars.filter((c) => {
          const c0 = cars0.find((o) => o.id === c.id);
          return c0 && Math.hypot(c.x - c0.x, c.z - c0.z) > 3;
        }).length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(5);
  await expect
    .poll(
      async () => {
        const peds = await page.evaluate(() => window.__ccc!.pedestrians());
        return peds.filter((p) => {
          const p0 = peds0.find((o) => o.id === p.id);
          return p0 && Math.hypot(p.x - p0.x, p.z - p0.z) > 2;
        }).length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(10);

  // Variedad de especies y personalidades.
  const species = new Set(peds0.map((p) => p.species));
  const personalities = new Set(peds0.map((p) => p.personality));
  expect(species.size).toBeGreaterThanOrEqual(3);
  expect(personalities.size).toBeGreaterThanOrEqual(2);
});

test.describe('escritorio', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo teclado');

  test('roba un auto del tráfico: sale de la circulación y los testigos se enteran', async ({ page }) => {
    await ready(page);
    await expect.poll(() => page.evaluate(() => window.__ccc!.traffic().length)).toBeGreaterThanOrEqual(10);

    // Se pone al costado de un auto del tráfico y aprieta E enseguida (sigue andando).
    const stolen = await page.evaluate(() => {
      const car = window.__ccc!.traffic().find((c) => c.speed > 0.5) ?? window.__ccc!.traffic()[0]!;
      const v = window.__ccc!.vehicles().find((x) => x.id === car.id)!;
      window.__ccc!.teleport(v.x + 1.3, 0.3, v.z + 1.3);
      return car.id;
    });
    await page.keyboard.press('KeyE');

    await expect.poll(() => page.evaluate(() => window.__ccc!.driving()?.vehicleId ?? null)).toBe(stolen);
    await expect
      .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'vehicle_stolen')))
      .toBe(true);
    const stillTraffic = await page.evaluate((id) => window.__ccc!.traffic().some((c) => c.id === id), stolen);
    expect(stillTraffic).toBe(false);
    // El conductor queda en la calle como un peatón más y quiere su auto.
    await expect.poll(() => page.evaluate((id) => window.__ccc!.pedestrians().some((p) => p.stolenCar === id), stolen)).toBe(true);
  });
});
