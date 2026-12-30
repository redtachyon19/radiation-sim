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

test('home links to every part', async ({ page }) => {
  await page.goto('/');
  for (const [name, hash] of [['Body', 'body'], ['CT scanner', 'ct'], ['Radiation therapy', 'therapy']]) {
    await page.goto('/');
    await page.getByRole('heading', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/${hash}`));
  }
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
  await expect(page.getByRole('button', { name: /^Chest/ })).toHaveCount(0);
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: 'Radiation therapy' }).click();
  await expect(page.getByRole('button', { name: 'Lung' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Prostate' })).toBeVisible();
});

test('the woman comes first, with her own body, scan and treatment cases', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page.getByRole('radio', { name: 'Woman' })).toBeChecked();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Uterus' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Prostate' })).toHaveCount(0);
  await expect(page.getByText('178')).toBeVisible();
  await page.getByRole('link', { name: 'CT scanner' }).click();
  await expect(page.getByRole('radio', { name: 'Woman' })).toBeChecked();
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
  await page.goto('/');
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (location.hash.length < 3 || !document.querySelector('.chart')) return;
      history.replaceState(null, '', '#/');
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
  await page.getByRole('radio', { name: 'Woman' }).check();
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
