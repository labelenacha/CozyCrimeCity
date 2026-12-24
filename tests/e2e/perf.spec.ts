import { expect, test } from '@playwright/test';

// Prueba opt-in (`npm run test:perf`): necesita GPU real; con render por software no mide nada útil.
test('rendimiento simulado: móvil horizontal, CPU 4× más lenta', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.locator('#start-play-btn').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');

  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'desconocido';
  });
  console.log(`[perf] renderer: ${renderer}`);
  expect(
    renderer,
    'La medición necesita una GPU real (el renderer es por software: SwiftShader/llvmpipe)',
  ).not.toMatch(/swiftshader|llvmpipe|software/i);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.waitForTimeout(2000); // calentamiento

  // Joystick: se arrastra en círculo para que el gatito recorra el barrio.
  const vp = page.viewportSize()!;
  const cx = vp.width * 0.2;
  const cy = vp.height * 0.6;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  let prev = await page.evaluate(() => window.__ccc!.playerPosition());
  let moved = 0; // recorrido total (el círculo del joystick vuelve cerca del punto de partida)

  const measure = page.evaluate(
    () =>
      new Promise<{ deltas: number[]; calls: number; city: number }>((resolve) => {
        const deltas: number[] = [];
        let maxCalls = 0;
        let maxCity = 0;
        let last = performance.now();
        const end = last + 6000;
        const tick = (now: number) => {
          deltas.push(now - last);
          last = now;
          maxCalls = Math.max(maxCalls, window.__ccc!.drawCalls());
          maxCity = Math.max(maxCity, window.__ccc!.cityDrawCalls());
          if (now < end) requestAnimationFrame(tick);
          else resolve({ deltas, calls: maxCalls, city: maxCity });
        };
        requestAnimationFrame(tick);
      }),
  );

  const start = Date.now();
  while (Date.now() - start < 6000) {
    const a = ((Date.now() - start) / 6000) * Math.PI * 6;
    await page.mouse.move(cx + Math.cos(a) * 50, cy + Math.sin(a) * 50);
    await page.waitForTimeout(50);
    const p = await page.evaluate(() => window.__ccc!.playerPosition());
    moved += Math.hypot(p.x - prev.x, p.z - prev.z);
    prev = p;
  }
  await page.mouse.up();
  const { deltas: all, calls, city } = await measure;
  // El primer delta incluye el jitter de arranque de la medición.
  const deltas = all.slice(1);
  const slow = deltas.filter((d) => d > 20).length;

  const sorted = [...deltas].sort((a, b) => a - b);
  const mean = deltas.reduce((s, d) => s + d, 0) / deltas.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;
  const max = sorted[sorted.length - 1]!;
  const summary = `cuadros=${deltas.length} media=${mean.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${max.toFixed(2)}ms >20ms=${slow} movido=${moved.toFixed(1)}m drawCalls(max)=${calls} cityDrawCalls(max)=${city}`;
  console.log(`[perf] ${summary}`);
  test.info().annotations.push({ type: 'perf', description: `${renderer} | ${summary}` });

  // Los umbrales vienen del spec y no se aflojan. OJO: con vsync a 60 Hz la media queda en ~16,67 ms
  // frente al límite de 16,7 ms (margen de ~0,03 ms): el test solo es significativo en una pantalla de
  // 60 Hz o más, y un solo cuadro perdido (33 ms) basta para fallar la media. Si falla, repetirlo antes de
  // tratarlo como regresión; `>20ms` indica si fue un tropiezo aislado o lentitud sostenida.
  expect(moved, 'el gatito debe moverse durante la medición').toBeGreaterThan(2);
  expect(mean, `cuadros >20 ms: ${slow} de ${deltas.length}`).toBeLessThanOrEqual(16.7);
  expect(p95).toBeLessThanOrEqual(25);
  expect(calls).toBeLessThan(100);
  expect(city).toBeLessThan(40);
});
