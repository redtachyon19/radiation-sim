import { startupAssets } from './scripts/body/startupAssets.ts';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

const restingEditor: Plugin = {
  name: 'resting-editor',
  apply: 'serve',
  configureServer(server) {
    let saving = false;
    for (const route of ['/panam-preset', '/face-preset', '/body-preset']) server.middlewares.use(route, (request, response) => {
      const muscles = route === '/body-preset';
      const face = route === '/face-preset';
      const reply = (code: number, message: string) => {
        response.statusCode = code;
        response.end(message);
      };
      response.setHeader('Cache-Control', 'no-store');
      if (saving) return reply(409, 'Save in progress. Try again.');
      if (request.method === 'GET') {
        const state = '.cache/panam-editor/state.json';
        const saved = existsSync(state);
        if (face || muscles) {
          response.setHeader('Content-Type', 'application/json');
          return response.end(JSON.stringify(saved ? JSON.parse(readFileSync(state, 'utf8'))[muscles ? 'muscles' : 'face'] ?? [] : []));
        }
        if (saved) response.setHeader('X-Panam-Weights', JSON.parse(readFileSync(state, 'utf8')).weights.join(','));
        response.setHeader('Content-Type', 'application/octet-stream');
        return response.end(readFileSync(saved ? '.cache/panam-editor/skin.bin' : 'src/body/data/female/skin.bin'));
      }
      if (request.method !== 'POST' || request.headers.origin !== `http://${request.headers.host}` ||
          !/^localhost:|^127\.0\.0\.1:|^\[::1\]:/.test(request.headers.host ?? '') ||
          request.headers['content-type'] !== 'application/json') return reply(403, 'Not allowed');
      const limit = face || muscles ? 65536 : 128;
      let body = '';
      request.on('data', part => { if (body.length < limit) body += part; });
      request.on('end', () => {
        if (saving) return reply(409, 'Save in progress. Try again.');
        if (body.length >= limit) return reply(400, 'Invalid preset');
        let pair;
        try { pair = JSON.parse(body); } catch { return reply(400, 'Invalid preset'); }
        if (!Array.isArray(pair) || (face || muscles
          ? !pair.every(row => Array.isArray(row) && row.length === 2 && row.every(Number.isFinite))
          : pair.length !== 2 || !pair.every(x => Number.isInteger(x) && x >= 0 && x <= 100)))
          return reply(400, 'Invalid preset');
        saving = true;
        const run = spawn('.venv/bin/python', ['scripts/body/panam_save.py', ...(face ? ['--face'] : muscles ? ['--muscles'] : [])], { cwd: import.meta.dirname });
        run.stderr.resume();
        run.stdin.on('error', () => {});
        run.stdin.end(body);
        run.on('error', () => reply(500, 'Could not start mesh update.'));
        run.on('close', code => {
          saving = false;
          if (!response.writableEnded) reply(code === 0 ? 200 : 500, code === 0 ? 'Saved' : 'Save failed. Check the source meshes and Python environment.');
        });
      });
    });
    let savingMale = false;
    server.middlewares.use('/save-preset', (request, response) => {
      const answer = (code: number, text: string) => { response.statusCode = code; response.end(text); };
      const which = request.url?.replace(/^\//, '');
      if (request.method !== 'POST' || request.headers.origin !== `http://${request.headers.host}` || !['flaccid', 'erect'].includes(which ?? '')) return answer(403, 'Not allowed');
      if (savingMale) return answer(409, 'Another preset is saving. Try again shortly.');
      savingMale = true;
      const run = spawn('.venv/bin/python', ['-W', 'ignore', 'scripts/body/presets.py', 'save', which!], { cwd: import.meta.dirname });
      run.stdout.resume();
      run.stderr.resume();
      run.stdin.on('error', () => {});
      run.on('error', () => answer(500, 'Python could not start'));
      run.on('close', code => {
        savingMale = false;
        if (!response.writableEnded) answer(code ? 400 : 200, code ? 'Mesh update failed. Check the preset and model files.' : 'Saved');
      });
      request.on('aborted', () => run.stdin.destroy());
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
