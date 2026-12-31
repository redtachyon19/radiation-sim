import { mkdirSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';

const base = process.env.URL ?? 'http://localhost:4173';
const root = new URL('../', import.meta.url).pathname;
mkdirSync(`${root}docs/images`, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (hash: string) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/#/${hash}`);
  return page;
};
const save = (p: Page, name: string) => p.screenshot({ path: `${root}docs/images/${name}.png` });

const body = async () => {
  const p = await open('body');
  await p.locator('.scene[data-layers="4"]').waitFor({ timeout: 60_000 });
  await p.getByRole('checkbox', { name: 'Show Skin' }).uncheck();
  await p.getByRole('checkbox', { name: 'Show Hair' }).uncheck();
  await p.waitForTimeout(6000);
  await save(p, 'body');
  await p.getByRole('radio', { name: 'Muscles' }).check();
  await p.locator('.scene[data-layers="5"]').waitFor({ timeout: 60_000 });
  await p.waitForTimeout(8000);
  await p.locator('.scene').screenshot({ path: `${root}docs/images/muscles.png` });
};
const woman = async () => {
  const p = await open('body');
  await p.getByRole('radio', { name: 'Female' }).check();
  await p.locator('.scene[data-layers="4"]').waitFor({ timeout: 60_000 });
  await p.getByRole('checkbox', { name: 'Show Skin' }).uncheck();
  await p.getByRole('checkbox', { name: 'Show Hair' }).uncheck();
  await p.waitForTimeout(6000);
  await save(p, 'body-female');
  await p.goto(`${base}/#/therapy`);
  await p.getByRole('button', { name: 'Breast' }).click();
  await p.getByRole('row', { name: /^Milk glands/ }).waitFor({ timeout: 60_000 });
  await p.getByText(/Fast dose ready/).waitFor({ timeout: 60_000 });
  await save(p, 'therapy-breast');
};
const ct = async () => {
  const p = await open('ct');
  await p.getByText('Scan complete').waitFor({ timeout: 60_000 });
  await save(p, 'ct');
};
const therapy = async () => {
  const p = await open('therapy');
  await p.getByText(/Fast dose ready/).waitFor({ timeout: 60_000 });
  await save(p, 'therapy');
  await p.getByRole('radio', { name: '3D' }).check();
  await p.waitForTimeout(12_000);
  await save(p, 'therapy-3d');
};
await Promise.all([body().then(woman), ct().then(therapy)]);
await browser.close();
