import { expect, test as base, type Page } from '@playwright/test';

const test = base.extend<{ noErrors: void }>({
  noErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
const ready = (page: Page) => expect(page.getByText('Dose ready')).toBeAttached({ timeout: 40_000 });

test('home leads to every patient and every experiment', async ({ page }) => {
  for (const [name, hash] of [['Lung tumor', 'lung'], ['Brain tumor', 'brain'], ['Prostate cancer', 'prostate'], ['Breast tumor', 'breast'], ['Cervical cancer', 'cervix']]) {
    await page.goto('/');
    await page.getByRole('heading', { name }).click();
    await expect(page).toHaveURL(new RegExp(`#/patient/${hash}/problem`));
  }
  await page.goto('/');
  await page.getByRole('link', { name: /Why does metal ruin a scan/ }).click();
  await expect(page.getByRole('button', { name: /Metal hip/ })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/');
  await page.getByRole('link', { name: /Where does a beam leave its dose/ }).click();
  await expect(page.getByRole('heading', { name: 'Dose along beam 1' })).toBeVisible({ timeout: 40_000 });
});

test('a lung tumor from problem to a checked plan', async ({ page }) => {
  await page.goto('/#/patient/lung');
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '4', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Spinal cord/ }).click();
  await expect(page.getByText('On a CT scan')).toBeVisible();
  await page.getByRole('link', { name: 'Scan the patient' }).click();

  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  const image = (await page.locator('.canvas.main').boundingBox())!;
  const scale = (Math.min(image.width, image.height) - 4) / 54;
  const click = (x: number, y: number) => page.mouse.click(image.x + image.width / 2 + x * scale, image.y + image.height / 2 + y * scale);
  await click(8, 2);
  await expect(page.getByRole('alert')).toContainText('Try again');
  await click(-7.3, 1.9);
  await expect(page.getByRole('heading', { name: 'Found it' })).toBeVisible();
  await expect(page.getByText('The target reads')).toBeVisible();

  await page.getByRole('link', { name: 'Plan the treatment' }).click();
  await expect(page.getByRole('heading', { name: '5 of 6 goals met' })).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Show me a good plan' }).click();
  await expect(page.getByRole('heading', { name: 'This plan meets every goal' })).toBeVisible({ timeout: 40_000 });

  await page.getByRole('link', { name: 'Check the plan' }).click();
  await expect(page.getByRole('radio', { name: 'Photons' })).toHaveCount(0);
  await ready(page);
  await page.getByRole('button', { name: 'Follow the particles' }).click();
  await expect(page.getByText(/million particles, noise \d/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('radio', { name: 'Difference' })).toBeVisible();
  await page.getByRole('button', { name: 'Try protons' }).click();
  await expect(page).toHaveURL(/lung\/plan/);
  await expect(page.getByRole('radio', { name: 'Protons' })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'This plan meets every goal' })).toBeVisible({ timeout: 40_000 });
});

test('the plan survives going back to the scan', async ({ page }) => {
  await page.goto('/#/patient/prostate/plan');
  await ready(page);
  await page.getByRole('button', { name: 'Show me a good plan' }).click();
  await expect(page.getByLabel('Beam 4, degrees, exact value')).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Click the tumor in the scan' })).toBeVisible();
  await page.getByRole('link', { name: 'Plan the treatment' }).click();
  await expect(page.getByLabel('Beam 4, degrees, exact value')).toBeVisible();
});

test('changing a beam changes the goals', async ({ page }) => {
  await page.goto('/#/patient/cervix/plan');
  await ready(page);
  const hot = page.locator('.goals li').nth(1).locator('.figure');
  const before = await hot.textContent();
  await page.getByRole('button', { name: 'Add beam' }).click();
  await expect(hot).not.toHaveText(before!, { timeout: 20_000 });
  await page.getByText('All the numbers').click();
  await expect(page.getByRole('row', { name: /^Ovaries/ })).toBeVisible();
});

test('the same tumor can be seen in the other body', async ({ page }) => {
  await page.goto('/#/patient/lung/scan');
  await page.getByRole('link', { name: 'See it in a woman' }).click();
  await expect(page).toHaveURL(/lung-woman\/scan/);
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Show me' }).click();
  await expect(page.getByRole('heading', { name: 'Found it' })).toBeVisible();
});

test('the body can be explored layer by layer', async ({ page }) => {
  await page.goto('/#/patient/breast');
  await page.getByRole('radio', { name: 'Muscles' }).check();
  await expect(page.locator('.scene')).toHaveAttribute('data-layers', '5', { timeout: 40_000 });
});

test('scanner experiments run and compare with the true body', async ({ page }) => {
  await page.goto('/#/experiments/scanner/few-views');
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('radio', { name: 'Error' }).check();
  await expect(page.getByText('full color at 200 HU')).toBeVisible();
  await page.getByRole('button', { name: 'Few angles, iterative' }).click();
  await expect(page.getByText(/Solving: round/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('radio', { name: 'Woman' }).check();
  await expect(page.getByText('Scan complete')).toBeVisible({ timeout: 60_000 });
});

test('dragging a beam handle turns the beam', async ({ page }) => {
  await page.goto('/#/experiments/water');
  await ready(page);
  const box = (await page.locator('.canvas.main').boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const angle = page.getByLabel('Beam 1, degrees, exact value');
  await expect(angle).toHaveValue('0');
  await page.mouse.move(cx, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(cx + 200, cy, { steps: 6 });
  await page.mouse.up();
  await expect(angle).toHaveValue('90');
});

test('how it works explains scanning and treating', async ({ page }) => {
  await page.goto('/#/how/scan');
  await expect(page.getByRole('heading', { name: 'How the CT scanner works' })).toBeVisible();
  await page.getByRole('link', { name: 'Treating' }).click();
  await expect(page.getByRole('heading', { name: 'How the treatment simulator works' })).toBeVisible();
});

test('fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['', 'patient/lung/problem', 'patient/lung/scan', 'patient/lung/plan', 'patient/lung/check', 'experiments', 'experiments/scanner/implant', 'experiments/water', 'how/scan', 'how/dose']) {
    await page.goto(`/#/${path}`);
    await page.waitForTimeout(500);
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
    location.hash = '#/experiments/scanner/few-views';
  });
  await expect(page.locator('body')).toHaveAttribute('data-left', 'yes');
  await page.waitForTimeout(300);
});
