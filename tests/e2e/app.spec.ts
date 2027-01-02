import { expect, test as base, type Page } from '@playwright/test';

import { startupAssets } from '../../scripts/body/startupAssets.ts';

const test = base.extend<{ noErrors: void }>({
  noErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

const openParts = async (page: Page, ...systems: string[]) => {
  for (const name of systems) await page.getByRole('button', { name: `${name} system` }).click();
};

const card = (page: Page, name: string) => page.getByRole('navigation', { name: 'Simulations' }).getByRole('link', { name });

test('startup hides the app until the last texture and both cards are ready', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/torso-color*.webp*', async (route) => { await held; await route.continue(); });
  const request = page.waitForRequest('**/torso-color*.webp*');
  await page.goto('/');
  await request;
  await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', '4');
  await expect(page.locator('#startup')).toBeVisible();
  await expect(page.locator('.home')).toBeHidden();
  await expect(page.locator('#root')).toHaveJSProperty('inert', true);
  const sizes = startupAssets();
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  const expected = Math.floor(100 * (total - sizes['female/textures/torso-color.webp']) / total);
  const progress = page.getByRole('progressbar', { name: 'Model download' });
  await expect(progress).toHaveJSProperty('value', expected);
  await expect(page.locator('#startup output')).toHaveText(expected + '%');
  const meter = await progress.elementHandle();
  release();
  await expect.poll(() => meter!.evaluate((bar) => (bar as HTMLProgressElement).value)).toBe(100);
  await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
  await expect(page.locator('.home-stage canvas')).toBeVisible();
  await expect(page.locator('.simulations img')).toHaveCount(2);
  expect(await page.locator('.simulations img').evaluateAll((images) => images.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

test('startup still opens without progress metadata', async ({ page }) => {
  await page.route('/', async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain('id="model-sizes"');
    await route.fulfill({ response, body: html.replace('id="model-sizes"', 'id="missing-sizes"') });
  });
  await page.goto('/');
  await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
  await expect(card(page, 'CT scan')).toBeVisible();
  await expect(page.locator('.home-stage canvas')).toBeVisible();
});

test('startup offers a retry when a body texture cannot be decoded', async ({ page }) => {
  await page.route('**/torso-color*.webp*', (route) => route.fulfill({ body: 'invalid', contentType: 'image/webp' }), { times: 1 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load light version' })).toBeVisible();
  await expect(page.locator('.home')).toBeHidden();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
  await expect(card(page, 'CT scan')).toBeVisible();
});

test('switch simulations directly and return home', async ({ page }) => {
  await page.goto('/#/ct');
  const toggle = page.locator('button[popovertarget=simulations]');
  await expect(toggle).toHaveAccessibleName('CT scanner', { timeout: 45_000 });
  const menu = page.locator('#simulations');
  await toggle.click({ timeout: 45_000 });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  for (const [name, path] of [['Radiation therapy', 'therapy'], ['CT scanner', 'ct']]) {
    await toggle.click();
    await expect(menu.getByRole('link')).toHaveText([name]);
    await menu.getByRole('link', { name }).click();
    await expect(toggle).toHaveAccessibleName(name);
    await expect(page).toHaveURL(new RegExp('#/' + path + '$'));
    await expect(menu).toBeHidden();
    await expect(page.locator('.stage, .home-stage').first()).toBeVisible();
  }
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.home-side')).toBeVisible();
  await expect(page.locator('header.top')).toHaveCount(0);
});

test('the opening assembly runs once and stays off on both trips home', async ({ page }) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const home = document.querySelector('.home.assembling');
      if (!home) return;
      const cards = home.querySelector('.home-side')!;
      const body = home.querySelector('.scene');
      const opacity = body && Number(getComputedStyle(body).opacity);
      const fade = Number(getComputedStyle(cards).opacity);
      const detail = document.querySelector('.model-detail')!;
      if (Number(getComputedStyle(detail).opacity) !== fade) document.body.dataset.mismatch = 'yes';
      if (opacity && opacity < 1 && fade === 0) document.body.dataset.bones = 'yes';
      if (opacity === 1 && fade > 0 && fade < 1) document.body.dataset.cards = 'yes';
      if (document.body.dataset.finished) document.body.dataset.repeated = 'yes';
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
  });
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-bones', 'yes', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-cards', 'yes', { timeout: 45_000 });
  await expect(page.locator('.home.assembling')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-mismatch', 'yes');
  await expect(page.locator('header.top')).toHaveCount(0);
  await page.evaluate(() => { document.body.dataset.finished = 'yes'; });
  for (const name of ['CT scan', 'Radiation therapy']) {
    await card(page, name).click();
    await expect(page.locator('.body-card .scene canvas')).toBeVisible();
    await page.locator('.brand').click();
    await expect(page.locator('.home:not(.returning) .scene canvas')).toBeVisible();
    await expect(page.locator('body')).not.toHaveAttribute('data-repeated', 'yes');
    await expect(page.locator('.home-stage')).toHaveAttribute('data-skin', 'solid');
  }
});

test('the body is home, and both simulations open from its cards', async ({ page }) => {
  const patient = { timeout: 45_000 };
  await page.goto('/');
  await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  await expect(page.locator('.home.assembling')).toHaveCount(0);
  await card(page, 'CT scan').click(patient);
  await expect(page).toHaveURL(/#\/ct/);
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: 'Home', exact: true }).click(patient);
  await card(page, 'Radiation therapy').click(patient);
  await expect(page).toHaveURL(/#\/therapy/);
  await page.getByRole('link', { name: 'Home', exact: true }).click(patient);
  await expect(page.getByText('Click any part to read about it')).toBeVisible();
});

for (const name of ['CT scan', 'Radiation therapy']) {
  test(`home crossfades with ${name} even after choosing Scout`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/#/ct');
    await page.locator('.body-card .scene canvas').evaluate((canvas) => { canvas.dataset.original = 'yes'; });
    await page.getByRole('radio', { name: 'Scout', exact: true }).check();
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', '4', { timeout: 40_000 });
    const light: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/light-')) light.push(request.url()); });
    await expect(page.locator('.home-stage canvas')).toHaveAttribute('data-original', 'yes');
    await page.evaluate(() => {
      const sample = () => {
        const stage = document.querySelector('.home.leaving .home-stage');
        const lab = document.querySelector('.lab');
        if (stage && Number(getComputedStyle(stage).opacity) < 1) {
          const cards = [...document.querySelectorAll('.simulations a')];
          if (new DOMMatrix(getComputedStyle(stage).transform).m41 > 0 &&
              cards.length === 2 && cards.every((card) => Number(getComputedStyle(card).opacity) < 1 &&
                new DOMMatrix(getComputedStyle(card).transform).m41 < 0)) document.body.dataset.split = 'yes';
          if (lab?.querySelector('.body-card canvas[data-original]') && stage.querySelector('.still-frame canvas') &&
              Number(getComputedStyle(stage).opacity) > 0 && Number(getComputedStyle(lab).opacity) > 0) document.body.dataset.overlap = 'yes';
        }
        if (lab?.querySelector('.toolbar') && lab.querySelector('.body-card canvas[data-original]')) {
          const opacity = Number(getComputedStyle(lab).opacity);
          if (opacity > 0 && opacity < 1) document.body.dataset.panelFade = 'yes';
          if (opacity === 1) return;
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await card(page, name).click();
    await expect(page.locator('body')).toHaveAttribute('data-split', 'yes');
    await expect(page.locator('body')).toHaveAttribute('data-panel-fade', 'yes');
    await expect(page.getByRole('radio', { name: 'Body', exact: true })).toBeChecked();
    await expect(page.locator('.home')).toHaveCount(0);
    await expect(page.locator('.lab')).toHaveCSS('opacity', '1');
    await expect(page.locator('.body-card .scene canvas')).toHaveAttribute('data-original', 'yes');
    await expect(page.locator('.body-card .scan-line')).toHaveCSS('opacity', '1');
    await expect(page.locator('body')).toHaveAttribute('data-overlap', 'yes');
    expect(light).toEqual([]);
    const line = page.locator('.body-card .scan-line');
    const before = Number(await line.getAttribute('aria-valuenow'));
    await page.locator('.body-card canvas').click({ position: { x: 50, y: 130 } });
    await expect(line).not.toHaveAttribute('aria-valuenow', String(before));

    const lab = page.locator('.lab');
    await lab.evaluate((node) => {
      const sample = () => {
        if (node.isConnected) {
          const opacity = Number(getComputedStyle(node).opacity);
          if (node.classList.contains('departing') && opacity > 0 && opacity < 1 &&
              node.querySelector('.body-card .still-frame canvas') && document.querySelector('.home.returning canvas[data-original]') &&
              Number(getComputedStyle(document.querySelector('.home-stage')!).opacity) > 0) {
            document.body.dataset.returnFade = 'yes';
          }
        } else {
          const stage = document.querySelector('.home.returning .home-stage');
          if (!stage) return;
          const cards = [...document.querySelectorAll('.simulations a')];
          const opacity = Number(getComputedStyle(stage).opacity);
          if (opacity > 0 && opacity < 1 && new DOMMatrix(getComputedStyle(stage).transform).m41 > 0 &&
              cards.length === 2 && cards.every((card) => Number(getComputedStyle(card).opacity) < 1 &&
                new DOMMatrix(getComputedStyle(card).transform).m41 < 0)) {
            document.body.dataset.returnSlide = 'yes';
            return;
          }
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.locator('body')).toHaveAttribute('data-return-fade', 'yes');
    await expect(page.locator('body')).toHaveAttribute('data-return-slide', 'yes');
    await expect(page.locator('.home.returning')).toHaveCount(0);
    await expect(lab).toHaveCount(0);
    await expect(page.locator('.home-stage canvas')).toHaveAttribute('data-original', 'yes');
    await expect(card(page, name)).toBeVisible();
  });
}

test('one switcher stays in the same place on every screen but home', async ({ page }) => {
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await page.goto('/#/ct');
  const places: number[] = [];
  for (const [name, url] of [['Radiation therapy', /#\/therapy/], ['Anatomy', /#\/body/], ['CT scanner', /#\/ct/]] as const) {
    await sections.getByRole('link', { name }).click({ timeout: 45_000 });
    await expect(page).toHaveURL(url);
    await expect(sections.locator('[aria-current]')).toHaveText(name);
    places.push((await sections.boundingBox())!.x);
  }
  expect(Math.max(...places) - Math.min(...places)).toBeLessThan(2);
  await page.getByRole('link', { name: 'Home', exact: true }).click({ timeout: 45_000 });
  await expect(page.getByRole('navigation', { name: 'Simulations' })).toBeVisible();
  await expect(sections).toHaveCount(0);
});

test('pointing at a card shows that simulation on the body', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('.home-stage');
  await expect(stage.locator('.scene')).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  await page.waitForTimeout(4000);
  const picture = () => stage.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  for (const [name, preview] of [['CT scan', 'ct'], ['Radiation therapy', 'therapy']]) {
    const before = await picture();
    await card(page, name).hover({ timeout: 45_000 });
    await expect(stage).toHaveAttribute('data-preview', preview);
    await expect.poll(async () => await picture() !== before, { timeout: 20_000 }).toBe(true);
  }
  await page.mouse.move(5, 5);
  await expect(stage).not.toHaveAttribute('data-preview', /./);
});

test('lab previews reset the camera and Explore anatomy preserves the adjusted view', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('.home-stage canvas');
  await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', '4', { timeout: 45_000 });
  const sample = () => canvas.evaluate((node: HTMLCanvasElement) => {
    const ctx = new OffscreenCanvas(96, 60).getContext('2d')!;
    ctx.drawImage(node, 0, 0, 96, 60);
    return Array.from(ctx.getImageData(0, 0, 96, 60).data);
  });
  const explore = page.locator('.home-side .explore');
  for (const link of [card(page, 'CT scan'), card(page, 'Radiation therapy'), explore]) {
    await link.hover();
    await expect.poll(async () => (await sample()).some(Boolean)).toBe(true);
    // Wait for the preview materials and scan or beam overlays to be drawn.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    let reference = await sample();
    const difference = async () => {
      const pixels = await sample();
      return pixels.reduce((sum, value, i) => sum + Math.abs(reference[i] - value), 0) / pixels.length;
    };
    await page.mouse.move(920, 380);
    await page.mouse.down();
    await page.mouse.move(675, 310, { steps: 6 });
    await page.mouse.up();
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(780, 410, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await page.mouse.wheel(0, -600);
    await expect.poll(difference).toBeGreaterThan(5);
    if (link === explore) {
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const adjusted = await sample();
      await link.hover();
      await expect(page.locator('.home-stage')).toHaveAttribute('data-skin', 'faint');
      reference = adjusted;
      await expect.poll(difference).toBeGreaterThan(2);
      await page.mouse.move(5, 5);
    } else await link.hover();
    await expect.poll(difference).toBeLessThan(1);
  }
});

test('home stays fully covered until a simulation is highlighted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const stage = page.locator('.home-stage');
  await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', '5', { timeout: 45_000 });
  await expect(card(page, 'CT scan')).toBeVisible({ timeout: 45_000 });
  await expect(stage).toHaveAttribute('data-skin', 'solid');
  for (const name of ['CT scan', 'Radiation therapy']) {
    await card(page, name).hover();
    await expect(stage).toHaveAttribute('data-skin', 'half');
    await page.mouse.move(5, 5);
    await expect(stage).toHaveAttribute('data-skin', 'solid');
  }
});

test('only the woman has sweat modes, and only where her skin is solid', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.getByRole('radio', { name: 'Transparent' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Skeletal system' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Wet' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Skin' }).check({ timeout: 45_000 });
  await page.getByRole('radio', { name: 'Light sweat' }).check({ timeout: 45_000 });
  await page.getByRole('radio', { name: 'Wet' }).check({ timeout: 45_000 });
  await expect(page.getByRole('radio', { name: 'Wet' })).toBeChecked();
  await page.getByRole('radio', { name: 'Male pelvis' }).check({ timeout: 45_000 });
  await page.getByRole('radio', { name: 'Skin' }).check({ timeout: 45_000 });
  await expect(page.getByRole('radio', { name: 'Wet' })).toHaveCount(0);
});

test('the home cards step to the right, each as wide as the other', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const [first, second] = await Promise.all([1, 2].map(async (n) => (await page.locator(`.simulations a:nth-child(${n})`).boundingBox())!));
  expect(second.x - first.x).toBeGreaterThan(20);
  expect(first.width).toBeCloseTo(second.width, 0);
});

test('Explore anatomy swaps the cards for a panel down the whole left side', async ({ page }) => {
  const patient = { timeout: 45_000 };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const panel = page.getByRole('complementary', { name: 'Body' });
  const cards = page.getByRole('navigation', { name: 'Simulations' });
  await expect(cards).toBeVisible();
  await expect(panel).toBeHidden();
  await page.locator('.scene canvas').evaluate((c) => { c.dataset.same = 'yes'; });
  const explore = page.getByRole('link', { name: 'Explore anatomy' });
  const stage = page.locator('.home-stage');
  const skeleton = panel.getByRole('checkbox', { name: 'Show Skeletal system' });
  await explore.hover(patient);
  await expect(stage).toHaveAttribute('data-preview', 'anatomy');
  await expect(stage).toHaveAttribute('data-skin', 'faint');
  await page.mouse.move(5, 5);
  await expect(stage).toHaveAttribute('data-skin', 'solid');
  await explore.click(patient);
  await expect(cards).toBeHidden();
  await expect(stage).toHaveAttribute('data-skin', 'faint');
  await expect(panel.getByRole('radio', { name: 'Transparent' })).toBeChecked();
  await expect(skeleton).toBeChecked();
  await skeleton.uncheck();
  await expect(skeleton).not.toBeChecked();
  const box = (await panel.boundingBox())!;
  const main = (await page.locator('main').boundingBox())!;
  expect([box.x, box.y]).toEqual([main.x, main.y]);
  expect(box.height).toBeCloseTo(main.height, 0);
  await expect(page.locator('.scene canvas')).toHaveAttribute('data-same', 'yes');
  const sex = (await panel.locator('.segmented').first().boundingBox())!;
  await page.goBack();
  await expect(cards).toBeVisible();
  await expect(panel).toBeHidden();
  await expect(stage).toHaveAttribute('data-skin', 'solid');
  await explore.click(patient);
  await expect(skeleton).toBeChecked();
  await page.goto('/#/ct');
  expect((await page.locator('.body-rest .segmented').boundingBox())!.x).toBeCloseTo(sex.x, 0);
  await page.getByRole('link', { name: 'Explore anatomy' }).click(patient);
  await expect(panel.getByRole('radio', { name: 'Transparent' })).toBeChecked();
  await expect(skeleton).toBeChecked();
});

test('the line on the body card sets where to scan, in all three views', async ({ page }) => {
  await page.goto('/#/ct');
  const line = page.getByRole('slider', { name: 'Scan height' });
  for (const view of ['Scout', 'Coronal', 'Body']) {
    await page.getByRole('radio', { name: view, exact: true }).check();
    const box = (await line.boundingBox())!;
    const before = Number(await line.getAttribute('aria-valuenow'));
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + box.height / 2 + 30, { steps: 4 });
    await page.mouse.up();
    expect(Number(await line.getAttribute('aria-valuenow')), view).toBeLessThan(before - 5);
  }
  await line.focus();
  const before = Number(await line.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowUp');
  await expect(line).toHaveAttribute('aria-valuenow', String(+(before + 0.5).toFixed(1)));
});

test('the body card shares the detailed body across views and its systems open and close', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (r) => { if (/\.(bin|webp|jpg)$/.test(r.url())) files.push(r.url().split('/').pop()!); });
  await page.goto('/#/ct');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('radio', { name: 'Body', exact: true })).toBeChecked();
  const body = page.locator('.body-card .scene');
  await expect(body).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
  await expect(page.getByRole('checkbox', { name: 'Liver' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Digestive system' }).click();
  await page.getByRole('checkbox', { name: 'Liver' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Show Digestive system' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Show Muscular system' }).check();
  await expect(body).toHaveAttribute('data-layers', '5', { timeout: 30_000 });
  await body.locator('canvas').evaluate((canvas) => { canvas.dataset.original = 'yes'; });
  for (const view of ['Scout', 'Coronal', 'Body']) await page.getByRole('radio', { name: view, exact: true }).check();
  await expect(body.locator('canvas')).toHaveAttribute('data-original', 'yes');
  await page.getByRole('link', { name: 'Methods' }).click();
  await page.getByRole('link', { name: 'Simulation', exact: true }).click();
  await expect(body.locator('canvas')).toHaveAttribute('data-original', 'yes');
  expect(files.filter((f) => f.startsWith('light-'))).toEqual([]);
});

test('body shows its parts and switches views', async ({ page }) => {
  await page.goto('/#/body');
  const scene = page.locator('.home-stage .scene');
  await expect(scene).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  await openParts(page, 'Integumentary', 'Respiratory', 'Muscular');
  await expect(page.getByRole('checkbox', { name: 'Skin', exact: true })).toBeChecked();
  const lungs = page.getByRole('checkbox', { name: 'Lungs' });
  await lungs.uncheck();
  await expect(lungs).not.toBeChecked();
  await expect(page.getByRole('radio', { name: /^(Muscles|Skeleton|Organs)$/ })).toHaveCount(0);
  const muscles = page.getByRole('checkbox', { name: 'Muscles', exact: true });
  const skeleton = page.getByRole('checkbox', { name: 'Show Skeletal system' });
  const hair = page.getByRole('checkbox', { name: 'Hair', exact: true });
  await muscles.check();
  await skeleton.uncheck();
  await hair.check();
  for (const view of ['Half', 'Skin', 'Transparent', 'Skin', 'Half', 'Transparent']) {
    await page.getByRole('radio', { name: view, exact: true }).check();
    await expect(lungs).not.toBeChecked();
    await expect(skeleton).not.toBeChecked();
    await expect(muscles).toBeChecked();
    await expect(hair).toBeChecked();
  }
});

test('clicking the body names the part', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Click any part to read about it')).toBeVisible();
  await expect(page.locator('.home-stage .scene')).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  const box = (await page.locator('.home-stage canvas').boundingBox())!;
  const side = (await page.locator('.home-side').boundingBox())!;
  await expect(async () => {
    await page.mouse.click(side.width + (box.width - side.width) / 2, box.y + box.height / 2);
    await expect(page.locator('.picked h2')).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
});

test('scanner finishes a scan and compares it with the true body', async ({ page }) => {
  await page.goto('/#/ct');
  await page.getByLabel('Angles, exact value').fill('60');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: 'Error' }).check();
  await expect(page.getByText('full color at 200 HU')).toBeVisible();
  await page.getByRole('radio', { name: 'Iterative' }).check();
  await expect(page.getByText(/Solving: round/)).toBeVisible({ timeout: 20_000 });
});

test('planner responds to beams, radiation type and patient', async ({ page }) => {
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  const lungs = page.getByRole('row', { name: /^Lungs/ }).getByRole('cell').first();
  const before = await lungs.textContent();
  await page.getByLabel('Angle 1, degrees, exact value').fill('90');
  await expect(lungs).not.toHaveText(before!, { timeout: 20_000 });
  await page.getByRole('radio', { name: 'Protons' }).check();
  await expect(page.getByRole('columnheader', { name: 'Average, photons' })).toBeVisible();
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(page.getByRole('row', { name: /^Testes/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
});

test('the male pelvis has only its own organs, scans and cases', async ({ page }) => {
  await page.goto('/#/body');
  await page.getByRole('radio', { name: 'Male pelvis' }).check({ timeout: 45_000 });
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  await openParts(page, 'Reproductive');
  await expect(page.getByRole('checkbox', { name: 'Prostate' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Uterus' })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Transparent' })).toBeChecked();
  await page.locator('.brand').click();
  await card(page, 'CT scan').click();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.locator('.brand').click();
  await card(page, 'Radiation therapy').click();
  await expect(page.getByRole('button', { name: 'Lung' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Prostate' })).toBeVisible();
});

test('the woman comes first, with her own body, scan and treatment cases', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.getByRole('radio', { name: 'Female' })).toBeChecked();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
  await openParts(page, 'Reproductive');
  await expect(page.getByRole('checkbox', { name: 'Uterus' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Prostate' })).toHaveCount(0);
  await page.getByRole('link', { name: 'CT scanner' }).click({ timeout: 45_000 });
  await expect(page.getByRole('radio', { name: 'Female' })).toBeChecked();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByRole('button', { name: 'Prostate' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Breast' }).click();
  await expect(page.getByRole('row', { name: /^Milk glands/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Cervix' }).click();
  await expect(page.getByRole('row', { name: /^Ovaries/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
});

test('dragging a beam handle turns the beam', async ({ page }) => {
  await page.goto('/#/therapy');
  await page.getByRole('button', { name: 'Water tank' }).click();
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  const box = (await page.locator('.canvas.main').boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const angle = page.getByLabel('Angle 1, degrees, exact value');
  await expect(angle).toHaveValue('0');
  await page.mouse.move(cx, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(cx + 200, cy, { steps: 6 });
  await page.mouse.up();
  await expect(angle).toHaveValue('90');
});

test('Monte Carlo runs and can be stopped', async ({ page }) => {
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Check with Monte Carlo' }).click();
  await expect(page.getByText(/million particles, noise \d/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('radio', { name: 'Difference' })).toBeVisible();
});

test('methods pages explain both simulators', async ({ page }) => {
  await page.goto('/#/ct/methods');
  await expect(page.getByRole('heading', { name: 'How the CT scanner works' })).toBeVisible();
  await page.goto('/#/therapy/methods');
  await expect(page.getByRole('heading', { name: 'How the treatment simulator works' })).toBeVisible();
});

test('fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['', 'body', 'ct', 'therapy', 'ct/methods']) {
    await page.goto(`/#/${path}`);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('leaving a page as its chart appears causes no error', async ({ page }) => {
  await page.goto('/#/therapy/methods');
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (location.hash !== '#/ct' || !document.querySelector('.chart')) return;
      history.replaceState(null, '', '#/therapy/methods');
      dispatchEvent(new HashChangeEvent('hashchange'));
      document.body.dataset.left = 'yes';
    }).observe(document.body, { childList: true, subtree: true });
    location.hash = '#/ct';
  });
  await expect(page.locator('body')).toHaveAttribute('data-left', 'yes');
  await page.waitForTimeout(300);
});

test('cartilage can be turned off on its own', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.getByRole('radio', { name: 'Transparent' })).toBeChecked({ timeout: 45_000 });
  await openParts(page, 'Skeletal');
  const cartilage = page.getByRole('checkbox', { name: 'Cartilage' });
  await expect(cartilage).toBeChecked();
  await cartilage.uncheck();
  await expect(page.getByRole('checkbox', { name: 'Skull and jaw' })).toBeChecked();
});

test('the switch on the body card changes the man in all three views', async ({ page }) => {
  await page.goto('/#/ct');
  await expect(page.getByRole('radio', { name: 'Erect' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  const picture = () => page.locator('.body-card canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  for (const view of ['Scout', 'Coronal', 'Body']) {
    await page.getByRole('radio', { name: view, exact: true }).check();
    await page.getByRole('radio', { name: 'Flaccid' }).check();
    if (view === 'Body') await expect(page.locator('.body-card .scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
    await page.waitForTimeout(view === 'Body' ? 4000 : 1000);
    const before = await picture();
    await page.getByRole('radio', { name: 'Erect' }).check();
    if (view !== 'Coronal') await expect.poll(async () => await picture() !== before, { timeout: 20_000 }).toBe(true);
  }
});

test('the man moves between his two states step by step, on the card and in the full viewer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const [path, scene] of [['/#/ct', '.body-card .scene'], ['/#/body', '.scene']]) {
    await page.goto(path);
    await page.getByRole('radio', { name: 'Male pelvis' }).check();
    if (path === '/#/ct') await page.getByRole('radio', { name: 'Body', exact: true }).check();
    await page.getByRole('radio', { name: 'Flaccid' }).check();
    await expect(page.locator(scene)).toHaveAttribute('data-layers', /[1-9]/, { timeout: 30_000 });
    await page.waitForTimeout(4000);
    await page.locator(`${scene} canvas`).evaluate((c: HTMLCanvasElement) => {
      const seen = new Set<string>();
      const look = () => { seen.add(c.toDataURL()); document.body.dataset.pictures = String(seen.size); requestAnimationFrame(look); };
      look();
    });
    await page.getByRole('radio', { name: 'Erect' }).check();
    await expect.poll(async () => Number(await page.locator('body').getAttribute('data-pictures')), { message: path, timeout: 20_000 }).toBeGreaterThan(3);
  }
});

test('the body and the titanium skeleton can be switched in every view, and keeps the view', async ({ page }) => {
  await page.goto('/#/ct');
  const side = page.getByRole('complementary', { name: 'Body' });
  const picture = () => side.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  for (const view of ['Scout', 'Coronal']) {
    await side.getByRole('radio', { name: view }).check();
    await page.waitForTimeout(800);
    const before = await picture();
    await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
    await expect.poll(async () => await picture() !== before, { message: view }).toBe(true);
    if (view === 'Scout') await page.getByRole('checkbox', { name: 'Titanium skeleton' }).uncheck();
  }
  await side.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(side.getByRole('radio', { name: 'Coronal' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Titanium skeleton' })).toBeChecked();
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByRole('radio', { name: 'Male pelvis' })).toBeChecked();
});

test('the titanium skeleton changes the scan itself, and there is no separate metal hip', async ({ page }) => {
  await page.goto('/#/ct');
  const image = page.locator('canvas.main, .main canvas').first();
  const picture = () => image.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  const bone = await picture();
  await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
  await expect(page.getByText('Scan complete')).toBeHidden();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  expect(await picture()).not.toBe(bone);
  await expect(page.getByText('Metal hip')).toHaveCount(0);
});

test('the scan lines up with the body card, with the results beside it and every control under it', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#/ct');
    for (const body of ['Female', 'Male pelvis']) {
      await page.getByRole('radio', { name: body }).check();
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const [card, scan, results, controls] = [await box('.body-card'), await box('.stage .canvas.main'), await box('.results'), await box('.controls')];
      const size = `${body} at ${width}`;
      expect(Math.abs(scan.y + 7 - card.y), size).toBeLessThan(1.5);
      expect(Math.abs(scan.height - 14 - card.height), size).toBeLessThan(1.5);
      expect(Math.abs(results.height - card.height), size).toBeLessThan(1.5);
      expect(results.x, size).toBeGreaterThan(scan.x + scan.width);
      expect(controls.y, size).toBeGreaterThan(card.y + card.height);
      if (body === 'Female') continue;
      const buttons = await box('.body-card .segmented');
      await page.getByRole('slider', { name: 'Scan height' }).press('Home');
      const line = await box('.scan-line');
      expect(buttons.y, size).toBeGreaterThan(line.y + line.height / 2);
      expect(buttons.y + buttons.height, size).toBeLessThan(card.y + card.height);
    }
  }
  for (const name of ['Tube voltage, kV', 'Radiation dose, mAs', 'Angles', 'Random photon noise']) await expect(page.getByLabel(name, { exact: true })).toBeVisible();
});

test('the arms can be put into the scan, the scout and the coronal picture', async ({ page }) => {
  await page.goto('/#/ct');
  const arms = page.getByRole('checkbox', { name: 'Arms in the scan' });
  const picture = (selector: string) => page.locator(selector).evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  for (const view of ['Scout', 'Coronal']) {
    await arms.uncheck();
    await page.getByRole('radio', { name: view }).check();
    await page.waitForTimeout(800);
    const before = await picture('.body-card canvas');
    await arms.check();
    await expect.poll(async () => await picture('.body-card canvas') !== before, { message: view }).toBe(true);
  }
  await expect(page.getByText(/^Scanning/)).toBeVisible();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(arms).toHaveCount(0);
});

test('changing the dose changes how the scan is made, not where', async ({ page }) => {
  await page.goto('/#/ct');
  const line = page.getByRole('slider', { name: 'Scan height' });
  await line.press('PageDown');
  const height = await line.getAttribute('aria-valuenow');
  await page.getByLabel('Radiation dose, mAs, exact value').fill('10');
  await expect(page.getByText('Normally 200')).toBeVisible();
  await expect(line).toHaveAttribute('aria-valuenow', height!);
  await expect(page.getByRole('heading', { name: 'Presets' })).toHaveCount(0);
});

test('every graph has something to show, next to the raw measurements', async ({ page }) => {
  await page.goto('/#/ct');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  const results = page.getByRole('complementary', { name: 'Results' });
  for (const [tab, title] of [['Brightness', 'How much of the image'], ['Energies', 'X-ray energies'], ['Detector', 'X-rays counted'], ['Line', 'Along the dashed line']]) {
    await results.getByRole('radio', { name: tab }).check();
    await expect(results.getByRole('heading', { name: title })).toBeVisible();
    await expect(results.locator('.chart canvas')).toBeVisible();
    await expect(results.getByRole('heading', { name: 'What the scanner measures' })).toBeVisible();
  }
  await results.getByRole('radio', { name: 'Tissues' }).check();
  await expect(results.getByRole('row', { name: /^Lung/i })).toBeVisible();
});

test('a scan is compared with a normal one, and says what was changed', async ({ page }) => {
  await page.goto('/#/ct');
  const dose = page.getByLabel('Radiation dose, mAs, exact value');
  await dose.fill('10');
  const results = page.getByRole('complementary', { name: 'Results' });
  await expect(results.getByText('5%')).toBeVisible({ timeout: 60_000 });
  await expect(results.getByText(/^\s*normal \d/).first()).toBeVisible();
  await expect(page.getByText('Normally 200')).toBeVisible();
  await dose.fill('200');
  await expect(page.getByText(/^Normally/)).toHaveCount(0);
  await expect(results.getByText('100%')).toBeVisible({ timeout: 60_000 });
  const filter = page.getByLabel('Filter', { exact: true });
  await filter.selectOption('none');
  await expect(page.getByText('Normally Hann')).toHaveCount(0);
  await expect(filter.locator('option').first()).toHaveText('Hann (smooth), default');
});

test('contrasts are offered only where they are of use', async ({ page }) => {
  await page.goto('/#/ct');
  const contrast = page.getByRole('group', { name: 'Contrast' });
  const line = page.getByRole('slider', { name: 'Scan height' });
  await expect(contrast.getByRole('radio', { name: 'Lung' })).toBeVisible();
  await expect(contrast.getByRole('radio', { name: 'Brain' })).toHaveCount(0);
  await contrast.getByRole('radio', { name: 'Lung' }).check();
  for (let i = 0; i < 40 && !(await contrast.getByRole('radio', { name: 'Brain' }).count()); i++) await line.press('PageUp');
  await expect(contrast.getByRole('radio', { name: 'Brain' })).toBeVisible();
  await expect(contrast.getByRole('radio', { name: 'Lung' })).toHaveCount(0);
  await expect(contrast.getByRole('radio', { name: 'Soft tissue' })).toBeChecked();
});

test('no setting is missing, and each explains itself when asked', async ({ page }) => {
  await page.goto('/#/ct');
  for (const name of ['Patient', 'X-ray beam', 'Physics', 'Reconstruction']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  for (const name of ['Titanium skeleton', 'Arms in the scan', 'Random photon noise', 'Beam hardening correction', 'Tube voltage, kV', 'Radiation dose, mAs', 'Angles', 'Filter']) {
    await expect(page.getByLabel(name, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `About ${name}`, exact: true })).toBeVisible();
  }
  const about = page.getByRole('button', { name: 'About Radiation dose, mAs' });
  const popup = page.getByRole('tooltip');
  await expect(popup).toHaveCount(0);
  await about.hover();
  await expect(popup).toContainText('Twice as many give the patient twice the dose');
  const [b, box] = [(await about.boundingBox())!, (await popup.boundingBox())!];
  expect(box.y + box.height < b.y || box.y > b.y + b.height, 'it does not cover its button').toBe(true);
  expect(box.x >= 0 && box.x + box.width <= page.viewportSize()!.width && box.y >= 0).toBe(true);
  await popup.hover();
  await expect(popup).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(popup).toHaveCount(0);
  await about.focus();
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await page.getByRole('radio', { name: 'Iterative' }).check();
  for (const name of ['Rounds', 'Smoothing']) await expect(page.getByLabel(name, { exact: true })).toBeVisible();
});

test('the body card stays as it is between the scanner and the planner', async ({ page }) => {
  await page.goto('/#/ct');
  const card = page.getByRole('complementary', { name: 'Body' });
  await card.getByRole('radio', { name: 'Coronal' }).check();
  await page.locator('.body-card').evaluate((el) => { el.dataset.kept = 'yes'; });
  await page.getByRole('slider', { name: 'Scan height' }).press('ArrowDown');
  const height = await page.getByRole('slider', { name: 'Scan height' }).getAttribute('aria-valuenow');
  const box = await page.locator('.body-card').boundingBox();
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('.body-card')).toHaveAttribute('data-kept', 'yes');
  await expect(card.getByRole('radio', { name: 'Coronal' })).toBeChecked();
  await expect(page.getByRole('slider', { name: 'Slice height' })).toHaveAttribute('aria-valuenow', height!);
  expect(await page.locator('.body-card').boundingBox()).toEqual(box);
  await page.getByRole('button', { name: /^Brain/ }).click();
  const brain = await page.getByRole('slider', { name: 'Slice height' }).getAttribute('aria-valuenow');
  expect(Number(brain)).toBeGreaterThan(160);
  await page.getByRole('link', { name: 'CT scanner' }).click();
  await expect(page.getByRole('slider', { name: 'Scan height' })).toHaveAttribute('aria-valuenow', brain!);
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByRole('button', { name: /^Brain/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the planner lines up like the scanner, and has lost nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const [card, views, results, controls] = [await box('.body-card'), await box('.views'), await box('.results'), await box('.controls')];
  for (const part of [views, results]) {
    expect(Math.abs(part.y - card.y)).toBeLessThan(1.5);
    expect(Math.abs(part.height - card.height)).toBeLessThan(1.5);
  }
  expect(controls.y).toBeGreaterThan(card.y + card.height);
  expect(await page.locator('.results').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  for (const name of ['axial', 'coronal', 'sagittal']) await expect(page.getByRole('img', { name: `${name} slice with dose` }).or(page.getByLabel(`${name} slice with dose`)).first()).toBeVisible();
  for (const name of ['Lung', 'Brain', 'Breast', 'Cervix', 'Water tank', 'Standard plan', 'Add beam', 'Check with Monte Carlo']) await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  for (const name of ['Margin, cm', 'Angle 1, degrees', 'Share 1', 'Titanium skeleton', 'Also show protons, dashed']) await expect(page.getByLabel(name, { exact: true })).toBeVisible();
  for (const tab of ['Depth', 'Across', 'Organs']) {
    await page.getByRole('group', { name: 'Graph' }).getByRole('radio', { name: tab }).check();
    await expect(page.locator('.results .chart canvas')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Add beam' }).click();
  await expect(page.getByLabel('Angle 4, degrees', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove beam 4' }).click();
  await expect(page.getByLabel('Angle 4, degrees', { exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: '3D' }).check();
  await expect(page.locator('.views .scene')).toBeVisible({ timeout: 30_000 });
});

test('a plan is compared with the standard one, and titanium changes it', async ({ page }) => {
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  const results = page.getByRole('complementary', { name: 'Dose results' });
  await expect(results.getByText(/^\s*normal/)).toHaveCount(0);
  await page.getByRole('button', { name: /^No margin/ }).click();
  await expect(results.getByText(/^\s*normal/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Normally 0.8')).toBeVisible();
  await page.getByRole('button', { name: /^Standard plan/ }).click();
  await expect(results.getByText(/^\s*normal/)).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
  await expect(results.getByText(/^\s*normal/).first()).toBeVisible({ timeout: 20_000 });
});

test('the water tank takes the place of the body', async ({ page }) => {
  await page.goto('/#/therapy');
  await page.getByRole('button', { name: /^Water tank/ }).click();
  await expect(page.getByText('The water tank is used instead of the body.')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Slice height' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^One beam/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'CT scanner' }).click();
  await expect(page.getByRole('slider', { name: 'Scan height' })).toBeVisible();
  await expect(page.getByText('The water tank is used')).toHaveCount(0);
});

test('the scale beside the scan names its tissues and follows the contrast', async ({ page }) => {
  await page.goto('/#/ct');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 60_000 });
  const scale = page.locator('.scale');
  await expect(scale.getByRole('img', { name: /What the grays mean: .*Water 0.*Lung −\d+.*Air −1,000/ })).toBeVisible();
  await expect(scale).toContainText('Soft tissue contrast');
  const picture = () => scale.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const before = await picture();
  await page.getByRole('radio', { name: 'Lung' }).check();
  await expect(scale).toContainText('Lung contrast');
  await expect.poll(async () => await picture() !== before).toBe(true);
  const lung = await picture();
  const image = (await page.locator('.stage > .canvas.main').boundingBox())!;
  await page.mouse.move(image.x + image.width / 2, image.y + image.height / 2);
  await expect.poll(async () => await picture() !== lung, { message: 'the arrow appears' }).toBe(true);
  await page.getByRole('radio', { name: 'Error' }).check();
  await expect(scale.getByRole('img', { name: 'Error, HU: Too bright 200, Correct 0, Too dark −200' })).toBeVisible();
});

test('the scale beside the treatment follows what is shown', async ({ page }) => {
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('img', { name: 'Dose, Gy: Prescribed 60, Thick line 57, Thin line 30, None 0' })).toBeVisible();
  await page.getByRole('radio', { name: '3D' }).check();
  await expect(page.getByRole('img', { name: 'Dose, Gy: Prescribed 60, Inner shell 57, Middle shell 30, Outer shell 12, None 0' })).toBeVisible();
});

test('the man moves in the 3D view of the treatment too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#/therapy');
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: '3D' }).check();
  const canvas = page.locator('.views .scene canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(5000);
  await canvas.evaluate((c: HTMLCanvasElement) => {
    const seen = new Set<string>();
    const look = () => { seen.add(c.toDataURL()); document.body.dataset.pictures = String(seen.size); requestAnimationFrame(look); };
    look();
  });
  await page.getByRole('radio', { name: 'Erect' }).check();
  await expect.poll(async () => Number(await page.locator('body').getAttribute('data-pictures')), { timeout: 20_000 }).toBeGreaterThan(5);
});

test('the treatment slice fills the same circle as the scan', async ({ page }) => {
  const ring = async (inset: number) => { const b = (await page.locator('.canvas.main').boundingBox())!; return [b.x + inset, b.y + inset, b.width - 2 * inset, b.height - 2 * inset].map(Math.round); };
  await page.goto('/#/ct');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 60_000 });
  const scan = await ring(7);
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  expect(await ring(14)).toEqual(scan);
  await expect(page.locator('.controls .planes canvas')).toHaveCount(2);
});

test('the dose in 3D has the colors of the scale', async ({ page }) => {
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: '3D' }).check();
  await expect(page.locator('.views .scene canvas')).toBeVisible({ timeout: 30_000 });
  const near = () => page.evaluate(() => {
    const read = (c: HTMLCanvasElement) => { const o = new OffscreenCanvas(c.width, c.height).getContext('2d')!; o.drawImage(c, 0, 0); return o.getImageData(0, 0, c.width, c.height); };
    const scale = document.querySelector<HTMLCanvasElement>('.scale canvas')!;
    const [bar, picture] = [read(scale), read(document.querySelector<HTMLCanvasElement>('.views .scene canvas')!).data];
    const k = scale.width / scale.clientWidth;
    return [0.95, 0.5].map((share) => {
      const y = Math.round((8 + ((1.1 - share) / 1.1) * (scale.clientHeight - 16)) * k);
      const from = (y * bar.width + Math.round(20 * k)) * 4;
      let count = 0;
      for (let i = 0; i < picture.length; i += 4) if (Math.hypot(...[0, 1, 2].map((c) => picture[i + c] - bar.data[from + c])) < 40) count++;
      return count;
    });
  });
  await expect.poll(async () => Math.min(...await near()), { timeout: 30_000 }).toBeGreaterThan(200);
});

test('the footer is one line with the repository, below everything else', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ['ct', 'therapy', 'body', 'ct/methods']) {
    await page.goto(`/#/${path}`);
    const footer = page.getByRole('contentinfo');
    await expect(footer).toHaveText('Educational models, not for medical use.Source code and credits on GitHub');
    await expect(footer.getByRole('link')).toHaveAttribute('href', 'https://github.com/redtachyon19/radiation-sim');
    await expect(page.locator('.stage, .home-stage, .prose').first()).toBeVisible({ timeout: 40_000 });
    await expect(footer, path).not.toBeInViewport();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(footer, path).toBeInViewport({ ratio: 0.95 });
    await expect(page.getByRole('link', { name: 'Home', exact: true }), path).toBeInViewport();
  }
});

test('the list on a methods page underlines the section being read', async ({ page }) => {
  for (const path of ['ct', 'therapy']) {
    await page.goto(`/#/${path}/methods`);
    const list = page.getByRole('navigation', { name: 'On this page' });
    const buttons = list.getByRole('button');
    await expect(buttons.first()).toHaveAttribute('aria-current', 'true');
    await expect(buttons.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    for (const i of [2, await buttons.count() - 2]) {
      await buttons.nth(i).click();
      await expect(buttons.nth(i)).toHaveAttribute('aria-current', 'true');
      await expect(list.locator('[aria-current]')).toHaveCount(1);
      expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByRole('banner').boundingBox())!.height);
    }
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -99999);
    await expect(buttons.first()).toHaveAttribute('aria-current', 'true');
  }
});

test('the presets come after the settings they fill in, and what to treat comes first', async ({ page }) => {
  const top = async (name: string) => (await page.getByRole('heading', { name: new RegExp(`^${name}`) }).boundingBox())!.y;
  await page.goto('/#/therapy');
  await expect(page.getByRole('heading', { name: 'What to treat' })).toBeVisible({ timeout: 40_000 });
  expect(await top('What to treat')).toBeLessThan(await top('Radiation'));
  expect(await top('Presets')).toBeGreaterThan(await top('Beams'));
  await page.getByRole('button', { name: 'Wide margin' }).click();
  await expect(page.getByLabel('Margin, cm, exact value')).toHaveValue('2');
  await page.getByLabel('Margin, cm, exact value').fill('1');
  await expect(page.locator('.shortcuts [aria-pressed=true]')).toHaveCount(0);
});

test('what to treat is one large line, and its choices are underlined like those among the settings', async ({ page }) => {
  const clear = 'rgba(0, 0, 0, 0)';
  await page.goto('/#/therapy');
  await expect(page.getByText(/Fast dose ready/)).toBeVisible({ timeout: 40_000 });
  const title = page.getByRole('heading', { name: 'What to treat' });
  const middle = async (l: typeof title) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; };
  for (const name of ['Lung', 'Brain', 'Breast', 'Cervix', 'Water tank']) {
    const choice = page.locator('.treat').getByRole('button', { name });
    expect(Math.abs(await middle(choice) - await middle(title)), name).toBeLessThan(6);
    await expect(choice).toHaveCSS('background-color', clear);
  }
  await expect(page.locator('.treat').getByRole('button', { name: 'Lung' })).toHaveCSS('box-shadow', /rgb\(83, 221, 189\)/);
  for (const [path, group] of [['therapy', 'Radiation type'], ['ct', 'Method']]) {
    await page.goto(`/#/${path}`);
    const choices = page.getByRole('group', { name: group });
    await expect(choices).toHaveCSS('background-color', clear, { timeout: 40_000 });
    await expect(choices.locator('input:checked + span')).toHaveCSS('box-shadow', /rgb\(83, 221, 189\)/);
  }
});

test('each case says which disease it is, and the standard plan needs no words', async ({ page }) => {
  await page.goto('/#/therapy');
  const about = page.locator('.treat .hint');
  for (const [name, disease] of [['Lung', 'Cancer: non-small cell'], ['Brain', 'Cancer: a low-grade glioma'], ['Breast', 'Cancer: invasive breast'], ['Cervix', 'Cancer: cervical'], ['Water tank', 'Not a disease']]) {
    await page.locator('.treat').getByRole('button', { name }).click({ timeout: 40_000 });
    await expect(about).toContainText(disease);
  }
  await expect(page.locator('.shortcuts > .hint')).toHaveCount(1);
  await page.getByRole('button', { name: 'Wide margin' }).click();
  await expect(page.locator('.shortcuts > .hint')).toHaveCount(2);
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(about).toContainText('Cancer: prostate cancer', { timeout: 40_000 });
});

test('the total dose decides whether the tumor is treated and which organs are harmed', async ({ page }) => {
  await page.goto('/#/therapy');
  const safety = page.getByRole('region', { name: 'What this does to the patient' });
  const total = page.getByLabel('Total dose, Gy, exact value');
  await expect(safety.getByText('The tumor gets the dose it needs.')).toBeVisible({ timeout: 40_000 });
  await expect(safety.getByText('No organ is over its limit.')).toBeVisible();
  await expect(safety.getByRole('listitem')).toHaveCount(4);
  await total.fill('30');
  await expect(safety.getByText(/gets too little dose/)).toBeVisible();
  await expect(page.getByText('Normally 60')).toBeVisible();
  await total.fill('100');
  await expect(safety.getByText(/gets more than it needs/)).toBeVisible();
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(safety.getByText('The prostate gets the dose it needs.')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'One beam' }).click();
  await expect(safety.getByText(/organs? (is|are) over the limit/)).toBeVisible({ timeout: 20_000 });
  await expect(safety.getByText('More likely now: a dying or broken hip bone.')).toBeVisible();
  await page.getByRole('button', { name: 'Water tank' }).click();
  await expect(safety.getByText(/no one to harm/)).toBeVisible();
  await expect(total).toHaveValue('2');
});

test('a slow full download can switch to Light without losing the route', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/torso-color*.webp*', async (route) => { await held; await route.continue(); });
  try {
    await page.goto('/?demo=1#/body');
    const light = page.getByRole('button', { name: 'Load light version' });
    await expect(light).toBeHidden();
    await expect(light).toBeVisible({ timeout: 9000 });
    const loading = page.waitForRequest('**/light-skin*.bin*');
    await light.click();
    await loading;
    await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
    await expect(page).toHaveURL(/\/\?demo=1#\/body$/);
    await expect(page.getByRole('radio', { name: 'Transparent' })).toBeChecked();
    await expect(page.locator('.home-stage canvas')).toBeVisible();
  } finally {
    release();
  }
});

test.describe('touch startup', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'no-preference' });

  test('home detail switch overrides Auto for one load and reflects the actual model', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 670 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?demo=1#/');
    const detail = page.getByRole('group', { name: 'Model detail' });
    const light = detail.getByRole('radio', { name: 'Light' });
    const full = detail.getByRole('radio', { name: 'Full' });
    await expect(light).toBeChecked();
    await expect(detail).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    for (const [button, asset] of [[full, '**/torso-color*.webp*'], [light, '**/light-torso-color*.webp*']] as const) {
      const request = page.waitForRequest(asset);
      await button.tap();
      await request;
      await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
      await expect(button).toBeChecked();
      await expect(page).toHaveURL(/\/\?demo=1#\/$/);
    }
    await page.locator('.home-side .explore').tap();
    await expect(detail).toHaveCount(0);
  });

  test('tablet starts at 1024px and keeps the body when rotated', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
    const canvas = page.locator('.home-stage canvas');
    await expect(canvas).toBeVisible();
    await canvas.evaluate((el) => { el.dataset.original = 'yes'; });
    for (const width of [768, 1001, 1080, 1024]) {
      await page.setViewportSize({ width, height: width === 768 ? 1024 : 768 });
      await expect(canvas).toBeVisible();
      await expect(canvas).toHaveAttribute('data-original', 'yes');
      await expect(card(page, 'CT scan')).toBeVisible();
    }
  });

  test('phone starts directly with Light and opens all three screens by touch', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
    const canvas = page.locator('.home-stage canvas');
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveCSS('touch-action', 'pan-y');
    await canvas.evaluate((el) => { el.dataset.original = 'yes'; });
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    expect(resources.some((url) => url.includes('/light-skin'))).toBe(true);
    expect(resources.some((url) => url.includes('/vessels') && url.includes('.bin'))).toBe(false);
    for (const name of ['CT scan', 'Radiation therapy', 'Explore anatomy']) {
      await page.getByRole('link', { name: new RegExp(name) }).tap();
      if (name === 'Explore anatomy') {
        await expect(page.getByRole('radio', { name: 'Transparent' })).toBeChecked();
      } else {
        await expect(page.locator('.body-card .scene canvas')).toHaveAttribute('data-original', 'yes');
        await expect(page.locator('.lab')).toHaveCSS('opacity', '1');
        if (name === 'CT scan') await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
        else await expect(page.getByRole('button', { name: 'Lung' })).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.locator('.brand').tap();
      await expect(page.locator('.home:not(.returning, .exploring) canvas')).toHaveAttribute('data-original', 'yes');
    }
  });
});

test.describe('quality selection', () => {
  for (const profile of ['low memory', 'older CPU', 'iPad desktop mode', 'iPhone', 'data saver', 'interrupted startup']) {
    test(`${profile} starts with Light before downloading the body`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript((profile) => {
        Object.defineProperties(navigator, {
          deviceMemory: { value: profile === 'low memory' ? 4 : 8 },
          hardwareConcurrency: { value: profile === 'older CPU' ? 4 : 12 },
          maxTouchPoints: { value: profile === 'iPad desktop mode' ? 5 : 0 },
          userAgent: { value: profile === 'iPhone' ? 'Mozilla/5.0 (iPhone)' : 'Mozilla/5.0 (Macintosh)' },
          connection: { value: { saveData: profile === 'data saver' } },
        });
        if (profile === 'interrupted startup') sessionStorage.setItem('radiation-sim:full-model', 'starting');
      }, profile);
      const files: string[] = [];
      page.on('request', (r) => files.push(r.url()));
      await page.goto('/');
      await expect(page.locator('#startup')).toHaveCount(0, { timeout: 45_000 });
      expect(files.some((url) => url.includes('/light-skin'))).toBe(true);
      expect(files.filter((url) => /\/(skin|vessels|torso-color)[.-]/.test(url))).toEqual([]);
    });
  }
});
