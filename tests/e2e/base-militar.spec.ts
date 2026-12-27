import { expect, test, type Page } from '@playwright/test';

async function boardAt(page: Page, id: string): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await page.evaluate((carId) => {
    const v = window.__ccc!.vehicles().find((o) => o.id === carId)!;
    window.__ccc!.teleport(v.x - 1.9, 0.4, v.z - 0.8);
  }, id);
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => window.__ccc!.driving()?.vehicleId ?? null)).toBe(id);
}

const plane = (page: Page) => page.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'plane-1')!);

test('la avioneta sube con el stick, no deja bajar en el aire y aterriza al soltarlo', async ({ page }) => {
  test.setTimeout(120_000);
  await boardAt(page, 'plane-1');
  await expect(page.locator('.btn-accel')).toBeHidden();
  // Pantalla abajo-izquierda = +Z: a lo largo de la pista.
  await page.keyboard.down('KeyS');
  await page.keyboard.down('KeyA');
  await expect.poll(async () => (await plane(page)).y, { timeout: 40_000 }).toBeGreaterThan(5);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('plane-1');
  await page.keyboard.up('KeyS');
  await page.keyboard.up('KeyA');
  await expect.poll(async () => (await plane(page)).airborne, { timeout: 70_000 }).toBe(false);
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => window.__ccc!.driving())).toBeNull();
});

test('el tanque dispara su cañón con el botón de disparar', async ({ page }) => {
  await boardAt(page, 'tank-2');
  await page.keyboard.down('KeyK');
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().filter((i) => i.type === 'shot_fired' && i.detail === 'bazooka').length))
    .toBeGreaterThan(0);
  await page.keyboard.up('KeyK');
  // Su propio disparo no lo daña.
  const tank = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'tank-2')!);
  expect(tank.hp).toBe(tank.maxHp);
});
