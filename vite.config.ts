import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Rutas relativas: el build funciona igual en GitHub Pages (subcarpeta) o en la raíz de otro host.
  base: './',
  server: { host: true },
  build: {
    // Rapier (compat) trae su WASM embebido en base64 y pesa ~4,3 MB (≈1,6 MB gzip) en un chunk propio.
    // Se optimiza en H10 (WASM como archivo aparte + compresión del hosting).
    chunkSizeWarningLimit: 4500,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
