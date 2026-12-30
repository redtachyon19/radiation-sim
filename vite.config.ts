import { writeFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/** Lets tools/resting.html save its numbers. This only exists in the local dev server. */
const restingEditor: Plugin = {
  name: 'resting-editor',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/save-resting', (request, response) => {
      const answer = (code: number, text: string) => { response.statusCode = code; response.end(text); };
      if (request.method !== 'POST' || request.headers.origin !== `http://${request.headers.host}`) return answer(403, 'Not allowed');
      let body = '';
      request.on('data', (part) => { body += part; });
      request.on('end', () => {
        try {
          const { use, look, sizes } = JSON.parse(body);
          const good = ['small', 'normal', 'large'].every((name) => {
            const { angles, foreskin, ...rest } = sizes[name];
            return angles.length === 7 && foreskin.length === 5 && [...angles, ...foreskin, ...['length', 'girth', 'scale', 'base', 'tip', 'hood'].map((k) => rest[k])].every(Number.isFinite);
          });
          const seen = ['tone', 'painted', 'amount', 'long', 'high', 'wide'].every((k) => Number.isFinite(look[k])) && /^#[0-9a-f]{6}$/.test(look.color);
          if (!good || !seen || !sizes[use]) return answer(400, 'Some numbers are missing');
          writeFileSync(new URL('./scripts/body/resting.json', import.meta.url), `${JSON.stringify({ use, look, sizes }, null, 1)}\n`);
          answer(200, 'Saved');
        } catch { answer(400, 'Not valid'); }
      });
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [react(), restingEditor],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
});
