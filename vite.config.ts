import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import preact from '@preact/preset-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

/** Public files the app shell needs offline (MediaPipe is cached at runtime instead). */
const PUBLIC_SHELL = ['manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];

/** Emit sw.js with the list of built files to precache; its content changes with every build. */
function serviceWorker(): Plugin {
  return {
    name: 'golf-coach-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', ...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...PUBLIC_SHELL];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync('sw/sw.js', 'utf8')
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace('__PRECACHE__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig(({ command }) => ({
  // GitHub Pages serves the app from /golf-coach/
  base: command === 'build' ? '/golf-coach/' : '/',
  plugins: [preact(), basicSsl(), serviceWorker()],
  server: { host: true, port: 5173 },
  test: {
    environment: 'node',
    setupFiles: ['fake-indexeddb/auto'],
  },
}));
