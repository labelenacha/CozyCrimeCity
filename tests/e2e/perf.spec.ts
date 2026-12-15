import { expect, test } from '@playwright/test';

// Prueba opt-in (`npm run test:perf`): necesita GPU real; con render por software no mide nada útil.
test('rendimiento simulado: móvil horizontal, CPU 4× más lenta', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });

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
  }
  await page.mouse.up();
  const { deltas, calls, city } = await measure;

  const sorted = [...deltas].sort((a, b) => a - b);
  const mean = deltas.reduce((s, d) => s + d, 0) / deltas.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;
  const max = sorted[sorted.length - 1]!;
  const summary = `cuadros=${deltas.length} media=${mean.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${max.toFixed(2)}ms drawCalls(max)=${calls} cityDrawCalls(max)=${city}`;
  console.log(`[perf] ${summary}`);
  test.info().annotations.push({ type: 'perf', description: `${renderer} | ${summary}` });

  expect(mean).toBeLessThanOrEqual(16.7);
  expect(p95).toBeLessThanOrEqual(25);
  expect(calls).toBeLessThan(100);
  expect(city).toBeLessThan(40);
});
