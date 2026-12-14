import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  // Esperar a que el gatito esté apoyado en el suelo.
  await expect.poll(() => page.evaluate(() => window.__ccc!.playerState().grounded)).toBe(true);
}

const position = (page: Page) => page.evaluate(() => window.__ccc!.playerPosition());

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
  expect(p.y).toBeCloseTo(0, 1);
  expect(errors).toEqual([]);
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
      await page.evaluate(() => window.__ccc!.teleport(0, 0, 2));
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
    await page.evaluate(() => window.__ccc!.teleport(-4, 0, -1.5));
    await page.waitForTimeout(200);
    // W + D = hacia -Z en el mundo. Se registra la altura máxima en la página (la terraza es corta).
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

  test('el botón Saltar hace saltar', async ({ page }) => {
    await ready(page);
    const btn = page.locator('.btn-jump');
    const box = (await btn.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(() => position(page).then((p) => p.y), { timeout: 2000 }).toBeGreaterThan(0.6);
    await page.mouse.up();
  });
});
