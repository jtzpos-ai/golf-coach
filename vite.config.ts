import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig(({ command }) => ({
  // GitHub Pages serves the app from /golf-coach/
  base: command === 'build' ? '/golf-coach/' : '/',
  plugins: [preact(), basicSsl()],
  server: { host: true, port: 5173 },
  test: {
    environment: 'node',
    setupFiles: ['fake-indexeddb/auto'],
  },
}));
