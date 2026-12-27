import { defineConfig, devices } from '@playwright/test';

// Con varios worktrees a la vez, `E2E_PORT` evita probar el build de otra carpeta.
const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: [{
    command: `pnpm run build && pnpm exec vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  }, {
    // Servidor del multijugador (`online.spec.ts`).
    command: 'pnpm run server',
    port: 8787,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  }],
  projects: [
    { name: 'desktop', testIgnore: /perf\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    // Móvil en horizontal: es la orientación objetivo del juego.
    { name: 'mobile-landscape', testIgnore: /perf\.spec\.ts/, use: { ...devices['Pixel 7 landscape'] } },
    // Prueba de rendimiento con GPU real: opt-in (`pnpm run test:perf`); CI no define PERF.
    ...(process.env.PERF === '1'
      ? [
          {
            name: 'perf',
            testMatch: /perf\.spec\.ts/,
            use: {
              ...devices['Pixel 7 landscape'],
              launchOptions: {
                args: ['--enable-gpu', '--ignore-gpu-blocklist', `--use-angle=${process.env.PERF_ANGLE ?? 'default'}`],
              },
            },
          },
        ]
      : []),
  ],
});
