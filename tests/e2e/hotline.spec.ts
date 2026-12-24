import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);
}

test('Hotline Miami: máscaras, lanzamiento de arma, ejecución, combo y reinicio instantáneo', async ({ page }) => {
  await ready(page);

  // 1. Cambiar máscara con M (richard -> tony)
  const initial = await page.evaluate(() => window.__ccc!.hotline());
  expect(initial.mask).toBe('richard');
  await page.keyboard.press('KeyM');
  await expect.poll(() => page.evaluate(() => window.__ccc!.hotline().mask)).toBe('tony');

  // 2. Lanzar arma con G hacia un peatón cercano -> derribo + combo + puntuación
  await page.evaluate(() => {
    const ccc = window.__ccc!;
    const sp = ccc.spawn();
    const id = ccc.placePedestrian(sp.x, sp.z + 2.2);
    if (!id) throw new Error('sin peatón disponible');
    ccc.teleport(sp.x, sp.y, sp.z);
    ccc.aimAt(sp.x, sp.z + 2.2);
  });
  await page.keyboard.press('KeyG');
  await expect.poll(() => page.evaluate(() => window.__ccc!.hotline().thrownCount)).toBeGreaterThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => window.__ccc!.hotline().score), { timeout: 3000 }).toBeGreaterThan(0);

  // 3. Acercarse al NPC derribado y ejecutarlo con X -> suma ejecución y combo >= 2
  await page.evaluate(() => {
    const ccc = window.__ccc!;
    const sp = ccc.spawn();
    ccc.teleport(sp.x, sp.y, sp.z + 1.5);
  });
  await page.keyboard.press('KeyX');
  await expect
    .poll(() => page.evaluate(() => window.__ccc!.incidents().some((i) => i.type === 'npc_executed')), { timeout: 3000 })
    .toBe(true);
  const afterExec = await page.evaluate(() => window.__ccc!.hotline());
  expect(afterExec.combo).toBeGreaterThanOrEqual(2);
  expect(afterExec.score).toBeGreaterThan(500);

  // 4. Activar Modo Hotline (H) y probar Reinicio Instantáneo (Backspace)
  await page.keyboard.press('KeyH');
  await expect.poll(() => page.evaluate(() => window.__ccc!.hotline().hotlineMode)).toBe(true);
  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate(() => window.__ccc!.hotline().restarts)).toBe(1);
  const afterRestart = await page.evaluate(() => window.__ccc!.hotline());
  expect(afterRestart.score).toBe(0);
  expect(afterRestart.disarmed).toBe(false);
});
