import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);
}

test('golpear a un peatón delante de testigos sube la búsqueda', async ({ page }) => {
  await ready(page);
  expect(await page.evaluate(() => window.__ccc!.wanted().level)).toBe(0);
  await expect(async () => {
    // El peatón tranquilo con más vecinos a menos de 9 m: así seguro hay un testigo.
    await page.evaluate(() => {
      const ccc = window.__ccc!;
      const peds = ccc.pedestrians();
      const calm = peds.filter((p) => p.reaction === 'none');
      const neighbours = (p: (typeof peds)[number]) => peds.filter((o) => o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 7).length;
      const p = calm.sort((a, b) => neighbours(b) - neighbours(a))[0]!;
      ccc.teleport(p.x - 0.6, p.y, p.z);
      ccc.face(Math.PI / 2);
    });
    await page.keyboard.press('KeyJ');
    await expect.poll(() => page.evaluate(() => window.__ccc!.wanted().level), { timeout: 1500 }).toBeGreaterThanOrEqual(1);
  }).toPass({ timeout: 20_000 });
});

test('con nivel 3 llegan perritos policía y una patrulla', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => window.__ccc!.setWanted(3));
  await expect.poll(() => page.evaluate(() => window.__ccc!.police().officers.length), { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => page.evaluate(() => window.__ccc!.police().cars.length), { timeout: 5000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('.wanted-hud')).toBeVisible();
});

test('quedarse quieto junto a un policía termina en la comisaría', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => window.__ccc!.setWanted(1));
  await expect.poll(() => page.evaluate(() => window.__ccc!.police().officers.length), { timeout: 5000 }).toBeGreaterThanOrEqual(1);
  await expect(async () => {
    // Se pone al lado del policía (que viene hacia él) y espera.
    await page.evaluate(() => {
      const ccc = window.__ccc!;
      const cop = ccc.police().officers[0]!;
      ccc.teleport(cop.x + 0.5, ccc.playerPosition().y + 0.5, cop.z);
    });
    await expect.poll(() => page.evaluate(() => window.__ccc!.caught()), { timeout: 2000 }).toBe(1);
  }).toPass({ timeout: 15_000 });
  // Tras el "¡alto!" y el puff aparece frente a la comisaría, sin búsqueda ni policías.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const { x, z } = window.__ccc!.playerPosition();
          const st = window.__ccc!.station();
          return Math.hypot(x - st.x, z - st.z);
        }),
      { timeout: 15_000 },
    )
    .toBeLessThan(2);
  expect(await page.evaluate(() => window.__ccc!.wanted().level)).toBe(0);
  await expect.poll(() => page.evaluate(() => window.__ccc!.police().officers.length)).toBe(0);
});

test('una patrulla encierra al gatito que maneja y lo baja del auto', async ({ page }) => {
  test.setTimeout(60_000);
  await ready(page);
  const car = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.occupiedBy === 'none')!);
  await page.evaluate((c) => window.__ccc!.teleport(c.x + 1.6, c.y, c.z), car);
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => window.__ccc!.driving())).not.toBeNull();
  await page.evaluate(() => window.__ccc!.setWanted(5));
  // Quieto en el auto: las patrullas vienen por los carriles hasta encerrarlo.
  await expect.poll(() => page.evaluate(() => window.__ccc!.caught()), { timeout: 40_000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__ccc!.driving()), { timeout: 5000 }).toBeNull();
});
