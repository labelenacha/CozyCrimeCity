import { expect, test } from '@playwright/test';

test('la maqueta carga, dibuja y simula sin errores', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(page.locator('#app canvas')).toBeVisible();

  // La simulación avanza a paso fijo.
  await expect.poll(() => page.evaluate(() => window.__ccc?.steps() ?? 0)).toBeGreaterThan(30);
  // El cubo cae por gravedad y se apoya en el suelo.
  await expect
    .poll(() => page.evaluate(() => window.__ccc?.playerPosition().y ?? 99))
    .toBeLessThan(0.6);

  expect(errors).toEqual([]);
});

test('el teclado mueve al jugador', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Los controles táctiles llegan en H1');
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  const start = await page.evaluate(() => window.__ccc!.playerPosition());

  await page.keyboard.down('KeyD');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyD');

  const end = await page.evaluate(() => window.__ccc!.playerPosition());
  // "Derecha" en pantalla isométrica = +X y -Z en el mundo.
  expect(end.x - start.x).toBeGreaterThan(0.5);
  expect(end.z - start.z).toBeLessThan(-0.5);
});
