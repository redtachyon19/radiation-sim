import { startupAssets } from './scripts/body/startupAssets.ts';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

const restingEditor: Plugin = {
  name: 'resting-editor',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/save-preset', (request, response) => {
      const answer = (code: number, text: string) => { response.statusCode = code; response.end(text); };
      const which = request.url?.replace(/^\//, '');
      if (request.method !== 'POST' || request.headers.origin !== `http://${request.headers.host}` || !['flaccid', 'erect'].includes(which ?? '')) return answer(403, 'Not allowed');
      const run = spawn('.venv/bin/python', ['-W', 'ignore', 'scripts/body/presets.py', 'save', which!], { cwd: import.meta.dirname });
      let said = '';
      run.stderr.on('data', (part) => { said += part; });
      run.on('error', () => answer(500, 'Python could not start'));
      run.on('close', (code) => { if (!response.writableEnded) answer(code ? 400 : 200, code ? said.trim().split('\n').pop() ?? '' : 'Saved'); });
      request.pipe(run.stdin);
    });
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

const sizes = JSON.stringify({
  standard: startupAssets(), assembly: startupAssets(true),
  mobile: { standard: startupAssets(false, true), assembly: startupAssets(true, true) },
});

export default defineConfig({
  base: './',
  plugins: [react(), restingEditor, {
    name: 'model-sizes',
    transformIndexHtml() {
      return [{
        tag: 'script', attrs: { type: 'application/json', id: 'model-sizes' },
        children: sizes, injectTo: 'head',
      }];
    },
  }],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
});
