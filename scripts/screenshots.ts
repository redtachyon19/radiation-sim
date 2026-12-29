import { mkdirSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';

const base = process.env.URL ?? 'http://localhost:4173';
const root = new URL('../', import.meta.url).pathname;
mkdirSync(`${root}docs/images`, { recursive: true });
mkdirSync(`${root}public/home`, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (hash: string) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/#/${hash}`);
  return page;
};
const save = (p: Page, name: string) => p.screenshot({ path: `${root}docs/images/${name}.png` });
const ready = (p: Page) => p.getByText('Dose ready').waitFor({ state: 'attached', timeout: 60_000 });
const go = (p: Page, hash: string) => p.goto(`${base}/#/${hash}`);
const goodPlan = async (p: Page) => {
  await ready(p);
  await p.getByRole('button', { name: 'Show me a good plan' }).click();
  await p.getByRole('heading', { name: 'This plan meets every goal' }).waitFor({ timeout: 60_000 });
  await p.waitForTimeout(400);
};
const card = async (id: string) => {
  const p = await open(`patient/${id}/plan`);
  await goodPlan(p);
  const box = (await p.locator('.canvas.main').boundingBox())!;
  const height = Math.min(box.height, box.width / 1.6);
  const width = height * 1.6;
  await p.screenshot({ path: `${root}public/home/${id}.png`, scale: 'css', clip: { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height } });
  await p.close();
};

const lung = async () => {
  const p = await open('patient/lung/problem');
  await p.waitForTimeout(9000);
  await save(p, 'problem');
  await go(p, 'patient/lung/scan');
  await p.getByText('Scan complete').waitFor({ timeout: 60_000 });
  await p.getByRole('button', { name: 'Show me' }).click();
  await p.waitForTimeout(400);
  await save(p, 'scan');
  await go(p, 'patient/lung/plan');
  await ready(p);
  await save(p, 'plan-first');
  await goodPlan(p);
  await save(p, 'plan');
  await p.getByRole('radio', { name: '3D' }).check();
  await p.waitForTimeout(12_000);
  await save(p, 'plan-3d');
};
const rest = async () => {
  for (const id of ['lung', 'brain', 'prostate', 'breast', 'cervix']) await card(id);
  const p = await open('experiments/scanner/few-views');
  await p.getByText('Scan complete').waitFor({ timeout: 60_000 });
  await save(p, 'experiment-scan');
  await go(p, 'experiments/water');
  await p.getByRole('heading', { name: 'Dose along beam 1' }).waitFor();
  await p.waitForTimeout(4000);
  await save(p, 'experiment-water');
};
const check = async () => {
  const p = await open('patient/brain/plan');
  await goodPlan(p);
  await go(p, 'patient/brain/check');
  await p.getByRole('button', { name: 'Follow the particles' }).click();
  await p.getByText('Points that agree').waitFor({ timeout: 150_000 });
  await save(p, 'check');
};
await Promise.all([lung(), rest()]);
await check();
const home = await open('');
await home.waitForTimeout(1000);
await home.screenshot({ path: `${root}docs/images/home.png`, fullPage: true });
await browser.close();
