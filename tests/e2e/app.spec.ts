import { expect, test as base } from '@playwright/test';

const test = base.extend<{ noErrors: void }>({
  noErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

test('the scanner is home, and every part can be reached from it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: 'Explore anatomy' }).click();
  await expect(page).toHaveURL(/#\/body/);
  await expect(page.getByRole('checkbox', { name: 'Show Skin' })).toBeVisible();
  // Without a graphics card, as here, drawing the full body holds the page for many seconds. With one it is under half a second.
  const patient = { timeout: 45_000 };
  await page.getByRole('link', { name: 'Radiation therapy' }).click(patient);
  await expect(page).toHaveURL(/#\/therapy/);
  await page.getByRole('link', { name: 'Radiation Sim' }).click(patient);
  await expect(page.getByRole('slider', { name: 'Scan height' })).toBeVisible();
});

test('the line on the body card sets where to scan, in all three views', async ({ page }) => {
  await page.goto('/');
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

test('the body card loads only the light body, and its systems open and close', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (r) => { if (/\.(bin|webp|jpg)$/.test(r.url())) files.push(r.url().split('/').pop()!); });
  await page.goto('/');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  expect(files.filter((f) => !f.startsWith('tissues'))).toEqual([]);
  await page.getByRole('radio', { name: 'Body', exact: true }).check();
  const body = page.locator('.body-card .scene');
  await expect(body).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
  await expect(page.getByRole('checkbox', { name: 'Liver' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Digestive system' }).click();
  await page.getByRole('checkbox', { name: 'Liver' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Show Digestive system' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Show Muscular system' }).check();
  await expect(body).toHaveAttribute('data-layers', '5', { timeout: 30_000 });
  expect(files.every((f) => /^(tissues|light-|titanium)/.test(f)), files.join()).toBe(true);
});

test('body shows its parts and switches views', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Skin' })).toBeChecked();
  await page.getByRole('button', { name: 'Liver' }).click();
  await expect(page.getByRole('heading', { name: 'Liver' })).toBeVisible();
  await expect(page.getByText('The largest solid organ')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Show Lungs' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Show Lungs' })).not.toBeChecked();
  await page.getByRole('radio', { name: 'Muscles' }).check();
  await expect(page.getByRole('checkbox', { name: 'Show Muscles' })).toBeChecked();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '5', { timeout: 30_000 });
});

test('scanner finishes a scan and compares it with the true body', async ({ page }) => {
  await page.goto('/#/ct');
  await page.getByRole('button', { name: 'Too few angles' }).click();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: 'Error' }).check();
  await expect(page.getByText('full color at 200 HU')).toBeVisible();
  await page.getByRole('button', { name: 'Few angles, iterative' }).click();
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
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Prostate' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Brain' })).toHaveCount(0);
  await page.getByRole('link', { name: 'CT scanner' }).click();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByRole('button', { name: 'Lung' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Prostate' })).toBeVisible();
});

test('the woman comes first, with her own body, scan and treatment cases', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.getByRole('radio', { name: 'Female' })).toBeChecked();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Uterus' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Prostate' })).toHaveCount(0);
  await expect(page.getByText('178')).toBeVisible();
  await page.getByRole('link', { name: 'CT scanner' }).click();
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

test('only the woman has sweat modes', async ({ page }) => {
  await page.goto('/#/body');
  await page.getByRole('radio', { name: 'Female' }).check();
  await page.getByRole('radio', { name: 'Wet' }).check();
  await expect(page.getByRole('radio', { name: 'Wet' })).toBeChecked();
  await page.getByRole('radio', { name: 'Male pelvis' }).check();
  await expect(page.getByRole('radio', { name: 'Wet' })).toHaveCount(0);
});

test('cartilage can be turned off on its own', async ({ page }) => {
  await page.goto('/#/body');
  const cartilage = page.getByRole('checkbox', { name: 'Show Cartilage' });
  await expect(cartilage).toBeChecked();
  await cartilage.uncheck();
  await expect(page.getByRole('checkbox', { name: 'Show Skull and jaw' })).toBeChecked();
});

test('the switch on the body card changes the man in all three views', async ({ page }) => {
  await page.goto('/');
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
  for (const [path, scene] of [['/', '.body-card .scene'], ['/#/body', '.scene']]) {
    await page.goto(path);
    await page.getByRole('radio', { name: 'Male pelvis' }).check();
    if (path === '/') await page.getByRole('radio', { name: 'Body', exact: true }).check();
    await page.getByRole('radio', { name: 'Flaccid' }).check();
    await expect(page.locator(scene)).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
    await page.waitForTimeout(4000);
    await page.locator(`${scene} canvas`).evaluate((c: HTMLCanvasElement) => {
      const seen = new Set<string>();
      const look = () => { seen.add(c.toDataURL()); document.body.dataset.pictures = String(seen.size); requestAnimationFrame(look); };
      look();
    });
    await page.getByRole('radio', { name: 'Erect' }).check();
    // A jump would show only two pictures.
    await expect.poll(async () => Number(await page.locator('body').getAttribute('data-pictures')), { message: path, timeout: 20_000 }).toBeGreaterThan(3);
  }
});

test('the body and the titanium skeleton can be switched in every view, and keeps the view', async ({ page }) => {
  await page.goto('/');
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
  await page.goto('/');
  const image = page.locator('canvas.main, .main canvas').first();
  const picture = () => image.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  const bone = await picture();
  await page.getByRole('checkbox', { name: 'Titanium skeleton' }).check();
  await expect(page.getByText('Scan complete')).toBeHidden();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  expect(await picture()).not.toBe(bone);
  await expect(page.getByText('Too few angles')).toBeVisible();
  await expect(page.getByText('Metal hip')).toHaveCount(0);
});

test('the scan lines up with the body card, with the results beside it and every control under it', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const body of ['Female', 'Male pelvis']) {
      await page.getByRole('radio', { name: body }).check();
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const [card, scan, results, controls] = [await box('.body-card'), await box('.stage .canvas.main'), await box('.results'), await box('.controls')];
      const size = `${body} at ${width}`;
      // The ring lies 7 pixels inside its canvas.
      expect(Math.abs(scan.y + 7 - card.y), size).toBeLessThan(1.5);
      expect(Math.abs(scan.height - 14 - card.height), size).toBeLessThan(1.5);
      expect(Math.abs(results.height - card.height), size).toBeLessThan(1.5);
      expect(results.x, size).toBeGreaterThan(scan.x + scan.width);
      expect(controls.y, size).toBeGreaterThan(card.y + card.height);
      if (body === 'Female') continue;
      // His buttons are inside the card, clear of the scan line even at its lowest.
      const buttons = await box('.body-card .segmented');
      await page.getByRole('slider', { name: 'Scan height' }).press('Home');
      const line = await box('.scan-line');
      expect(buttons.y, size).toBeGreaterThan(line.y + line.height / 2);
      expect(buttons.y + buttons.height, size).toBeLessThan(card.y + card.height);
    }
  }
  for (const name of ['Tube voltage, kV', 'Exposure, mAs', 'Angles', 'Random photon noise']) await expect(page.getByLabel(name, { exact: true })).toBeVisible();
});

test('the arms can be put into the scan, the scout and the coronal picture', async ({ page }) => {
  await page.goto('/');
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

test('a preset changes how the scan is made, not where', async ({ page }) => {
  await page.goto('/');
  const line = page.getByRole('slider', { name: 'Scan height' });
  await line.press('PageDown');
  const height = await line.getAttribute('aria-valuenow');
  await expect(page.getByRole('button', { name: /^Normal scan/ })).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Chest', 'Pelvis', 'Head']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Low dose/ }).click();
  await expect(page.getByLabel('Exposure, mAs, exact value')).toHaveValue('10');
  await expect(line).toHaveAttribute('aria-valuenow', height!);
  await page.getByRole('button', { name: /^Normal scan/ }).click();
  await expect(page.getByLabel('Exposure, mAs, exact value')).toHaveValue('200');
  await expect(line).toHaveAttribute('aria-valuenow', height!);
});

test('every graph has something to show, next to the raw measurements', async ({ page }) => {
  await page.goto('/');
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

test('a preset is compared with a normal scan, and marks what it changed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Low dose/ }).click();
  const results = page.getByRole('complementary', { name: 'Results' });
  await expect(results.getByText('5%')).toBeVisible({ timeout: 60_000 });
  await expect(results.getByText(/^\s*normal \d/).first()).toBeVisible();
  await expect(page.getByText('Normally 200')).toBeVisible();
  await page.getByRole('button', { name: /^Normal scan/ }).click();
  await expect(page.getByText(/^Normally/)).toHaveCount(0);
  await expect(results.getByText('100%')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'No filter' }).click();
  await expect(page.getByLabel('Filter', { exact: true })).toHaveValue('none');
  await expect(page.getByText('Normally Hann')).toHaveCount(0);
  await expect(page.getByLabel('Filter', { exact: true }).locator('option').first()).toHaveText('Hann (smooth), default');
  await page.getByRole('button', { name: 'No hardening correction' }).click();
  await expect(page.getByRole('checkbox', { name: 'Beam hardening correction' })).not.toBeChecked();
});

test('contrasts are offered only where they are of use', async ({ page }) => {
  await page.goto('/');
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
  await page.goto('/');
  for (const name of ['Patient', 'X-ray beam', 'Physics', 'Reconstruction']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  for (const name of ['Titanium skeleton', 'Arms in the scan', 'Random photon noise', 'Beam hardening correction', 'Tube voltage, kV', 'Exposure, mAs', 'Angles', 'Filter']) {
    await expect(page.getByLabel(name, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `About ${name}`, exact: true })).toBeVisible();
  }
  // Each explanation is a popup, there only while the pointer or the keyboard is on its button.
  const about = page.getByRole('button', { name: 'About Exposure, mAs' });
  const popup = page.getByRole('tooltip');
  await expect(popup).toHaveCount(0);
  await about.hover();
  await expect(popup).toContainText('Four times as many halves the grain');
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
  await page.goto('/');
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
  // The organ table fits without scrolling.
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
  await page.goto('/');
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
  // The new dose alone would change the picture once or twice.
  await expect.poll(async () => Number(await page.locator('body').getAttribute('data-pictures')), { timeout: 20_000 }).toBeGreaterThan(5);
});

test('the treatment slice fills the same circle as the scan', async ({ page }) => {
  const ring = async (inset: number) => { const b = (await page.locator('.canvas.main').boundingBox())!; return [b.x + inset, b.y + inset, b.width - 2 * inset, b.height - 2 * inset].map(Math.round); };
  await page.goto('/');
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
    await expect(page.locator('.stage, .prose').first()).toBeVisible({ timeout: 40_000 });
    await expect(footer, path).not.toBeInViewport();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(footer, path).toBeInViewport({ ratio: 0.95 });
    // The header stays in reach.
    await expect(page.getByRole('link', { name: 'CT scanner' }), path).toBeInViewport();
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
      // It stays below the header.
      expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByRole('banner').boundingBox())!.height);
    }
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -99999);
    await expect(buttons.first()).toHaveAttribute('aria-current', 'true');
  }
});

test('the presets come after the settings they fill in, and what to treat comes first', async ({ page }) => {
  const top = async (name: string) => (await page.getByRole('heading', { name: new RegExp(`^${name}`) }).boundingBox())!.y;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Presets' })).toBeVisible({ timeout: 40_000 });
  expect(await top('Presets')).toBeGreaterThan(await top('Reconstruction'));
  const angles = page.getByLabel('Angles, exact value');
  await page.getByRole('button', { name: 'Too few angles' }).click();
  await expect(angles).toHaveValue('60');
  // Changing a setting by hand leaves the preset.
  await angles.fill('90');
  await expect(page.locator('.shortcuts [aria-pressed=true]')).toHaveCount(0);
  await page.goto('/#/therapy');
  await expect(page.getByRole('heading', { name: 'What to treat' })).toBeVisible({ timeout: 40_000 });
  expect(await top('What to treat')).toBeLessThan(await top('Radiation'));
  expect(await top('Presets')).toBeGreaterThan(await top('Beams'));
  await page.getByRole('button', { name: 'Wide margin' }).click();
  await expect(page.getByLabel('Margin, cm, exact value')).toHaveValue('2');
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
