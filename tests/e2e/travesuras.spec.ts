import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length), { timeout: 5000 }).toBeGreaterThanOrEqual(10);
}

/** Pone al gatito pegado a un peatón tranquilo, mirándolo, y devuelve su id. */
async function standNextToPedestrian(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ccc = window.__ccc!;
    const me = ccc.playerPosition();
    const peds = ccc
      .pedestrians()
      .filter((p) => p.reaction === 'none')
      .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const p = peds[0]!;
    ccc.teleport(p.x - 0.6, p.y, p.z);
    ccc.face(Math.PI / 2);
    return p.id;
  });
}

test('golpear a un peatón lo marea y queda registrado', async ({ page }) => {
  await ready(page);
  await expect(async () => {
    const id = await standNextToPedestrian(page);
    await page.keyboard.press('KeyJ');
    await expect
      .poll(() => page.evaluate((id) => window.__ccc!.incidents().some((i) => i.type === 'npc_hit' && i.target === id), id), {
        timeout: 1000,
      })
      .toBe(true);
    const reaction = await page.evaluate((id) => window.__ccc!.pedestrians().find((p) => p.id === id)?.reaction, id);
    expect(['dizzy', 'knocked', 'shove']).toContain(reaction);
  }).toPass({ timeout: 15_000 });
  expect(await page.evaluate(() => window.__ccc!.punches())).toBeGreaterThanOrEqual(1);
});

test('golpear manejando no pega', async ({ page }) => {
  await ready(page);
  const car = await page.evaluate(() => window.__ccc!.vehicles().find((v) => v.occupiedBy === 'none')!);
  await page.evaluate((c) => window.__ccc!.teleport(c.x + 1.6, c.y, c.z), car);
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => window.__ccc!.driving())).not.toBeNull();
  const before = await page.evaluate(() => window.__ccc!.punches());
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__ccc!.punches())).toBe(before);
});
