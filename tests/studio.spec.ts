import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

function collectIssues(page: Page, baseURL: string) {
  const errors: string[] = [];
  const external: string[] = [];
  const baseOrigin = new URL(baseURL).origin;
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== baseOrigin && url.protocol !== 'data:' && url.protocol !== 'blob:') {
      external.push(request.url());
    }
  });
  return { errors, external };
}

async function statusText(page: Page): Promise<string> {
  return ((await page.getByTestId('status').textContent()) ?? '').trim();
}

async function expectPlaying(page: Page): Promise<void> {
  await expect.poll(() => statusText(page), { timeout: 3000 }).toMatch(/^Playing \d+ ms$/);
}

async function expectReady(page: Page): Promise<void> {
  await expect.poll(() => statusText(page), { timeout: 3000 }).toBe('Ready');
}

async function installStatusLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __statusLog?: string[] };
    holder.__statusLog = [];
    const element = document.querySelector('[data-testid="status"]');
    if (!element) {
      return;
    }
    const record = (): void => {
      const text = (element.textContent ?? '').trim();
      const log = holder.__statusLog;
      if (log && log[log.length - 1] !== text) {
        log.push(text);
      }
    };
    new MutationObserver(record).observe(element, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    record();
  });
}

async function setRange(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('studio loads core controls, presets, snippet, and no errors or external requests', async ({
  page,
  baseURL,
}) => {
  const issues = collectIssues(page, baseURL ?? 'http://127.0.0.1:4173');
  const response = await page.goto('/studio/', { waitUntil: 'networkidle' });
  expect(response?.ok()).toBe(true);

  await expect(page.getByTestId('scope-canvas')).toBeVisible();
  await expect(page.getByTestId('play-trigger')).toBeVisible();
  await expect(page.getByTestId('control-wave')).toBeVisible();
  await expect(page.getByTestId('control-freq')).toBeVisible();
  await expect(page.getByTestId('control-cutoff')).toBeVisible();
  await expect(page.getByTestId('control-filter-type')).toBeVisible();
  await expect(page.getByTestId('mutate')).toBeVisible();
  await expect(page.getByTestId('save-name')).toBeVisible();
  await expect(page.getByTestId('save-preset')).toBeVisible();
  await expect(page.getByTestId('copy-link')).toBeVisible();
  await expect(page.getByTestId('download-wav')).toBeVisible();
  await expect(page.getByTestId('copy-snippet')).toBeVisible();
  await expect(page.getByTestId('snippet-preview')).toBeVisible();
  await expect(page.getByTestId('test-toggle')).toBeVisible();
  await expect(page.getByTestId('test-tabs')).toBeVisible();

  const starterIds = [
    'soft-tap',
    'mechanical-click',
    'toggle-on',
    'toggle-off',
    'success-chime',
    'error-thud',
    'subtle-pop',
    'notification-ping',
  ];
  for (const id of starterIds) {
    await expect(page.getByTestId(`preset-${id}`)).toBeVisible();
  }
  await expect(page.getByTestId('preset-soft-tap')).toHaveAttribute('aria-pressed', 'true');

  await expect(page.getByTestId('status')).toHaveText('Ready');
  await expect(page.getByTestId('patch-name')).toHaveText('Soft Tap');
  await expect(page.getByTestId('snippet-preview')).toContainText('export function playTock(');

  const canvasBlank = await page.getByTestId('scope-canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext('2d');
    if (!ctx || canvas.width === 0 || canvas.height === 0) {
      return true;
    }
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 0 && !(data[i] === 247 && data[i + 1] === 245 && data[i + 2] === 240)) {
        return false;
      }
    }
    return true;
  });
  expect(canvasBlank).toBe(false);

  expect(issues.external).toEqual([]);
  expect(issues.errors).toEqual([]);
});

test('no horizontal overflow at desktop and mobile widths', async ({ page }) => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/studio/', { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: document.body.scrollWidth - document.body.clientWidth,
    }));
    expect(overflow.doc, `document overflow at ${size.width}px`).toBeLessThanOrEqual(1);
    expect(overflow.body, `body overflow at ${size.width}px`).toBeLessThanOrEqual(1);
  }
});

test('clicking a starter preset loads it, updates controls and hash, and plays', async ({
  page,
  baseURL,
}) => {
  const issues = collectIssues(page, baseURL ?? 'http://127.0.0.1:4173');
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await installStatusLog(page);

  await page.getByTestId('preset-mechanical-click').click();
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect(page).toHaveURL(/#patch=/);
  await expect(page.getByTestId('control-wave').locator('input[value="square"]')).toBeChecked();
  await expect(page.getByTestId('control-filter-type').locator('input[value="bandpass"]')).toBeChecked();
  await expect(page.getByTestId('control-freq')).toHaveValue('1800');
  await expect(page.locator('#freq-value')).toHaveText('1800 Hz');
  await expect(page.getByTestId('preset-mechanical-click')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('preset-soft-tap')).toHaveAttribute('aria-pressed', 'false');

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __statusLog?: string[] }).__statusLog?.some((text) =>
            /^Playing \d+ ms$/.test(text),
          ) ?? false,
      ),
    )
    .toBe(true);
  await expectReady(page);
  expect(issues.external).toEqual([]);
  expect(issues.errors).toEqual([]);
});

test('slider edit updates readout and hash without adding history entries', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const historyBefore = await page.evaluate(() => history.length);
  const hashBefore = await page.evaluate(() => location.hash);

  await setRange(page, 'control-freq', '1000');

  await expect(page.locator('#freq-value')).toHaveText('1000 Hz');
  await expect(page.getByTestId('control-freq')).toHaveValue('1000');
  await expect(page.locator('#save-state')).toHaveText('Unsaved changes');
  await expect(page.getByTestId('status')).toHaveText('Ready');
  await expect
    .poll(async () => page.evaluate(() => location.hash), { timeout: 3000 })
    .toMatch(/^#patch=/);
  const hashAfter = await page.evaluate(() => location.hash);
  expect(hashAfter).not.toBe(hashBefore);
  const historyAfter = await page.evaluate(() => history.length);
  expect(historyAfter).toBe(historyBefore);

  const flush = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    input.value = '1100';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const beforeChange = location.hash;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return { beforeChange, afterChange: location.hash };
  });
  expect(flush.beforeChange).toMatch(/^#patch=/);
  expect(flush.afterChange).toMatch(/^#patch=/);
  expect(flush.afterChange).not.toBe(flush.beforeChange);
  const historyAfterChange = await page.evaluate(() => history.length);
  expect(historyAfterChange).toBe(historyBefore);
});

test('Space plays on body, but not inside form controls or on key repeat', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await installStatusLog(page);

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.keyboard.press('Space');
  await expectPlaying(page);
  await expectReady(page);

  const slider = page.getByTestId('control-freq');
  await slider.focus();
  const before = await slider.inputValue();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await expect(slider).toHaveValue(before);
  await expect(page.getByTestId('status')).toHaveText('Ready');

  const playsBefore = await page.evaluate(
    () =>
      (window as unknown as { __statusLog?: string[] }).__statusLog?.filter((text) =>
        /^Playing \d+ ms$/.test(text),
      ).length ?? 0,
  );
  await page.evaluate(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        repeat: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.waitForTimeout(220);
  const playsAfter = await page.evaluate(
    () =>
      (window as unknown as { __statusLog?: string[] }).__statusLog?.filter((text) =>
        /^Playing \d+ ms$/.test(text),
      ).length ?? 0,
  );
  expect(playsAfter).toBe(playsBefore);
  await expect(page.getByTestId('status')).toHaveText('Ready');
});

test('context tester controls update state and play the active patch', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expectReady(page);

  const toggle = page.getByTestId('test-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle.locator('.switch__state')).toHaveText('On');
  await expectPlaying(page);
  await expectReady(page);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle.locator('.switch__state')).toHaveText('Off');
  await expectPlaying(page);
  await expectReady(page);

  const checkbox = page.getByTestId('test-checkbox');
  await expect(page.locator('#test-note')).toBeHidden();
  await checkbox.check();
  await expect(page.locator('#test-note')).toBeVisible();
  await expectPlaying(page);
  await expectReady(page);

  await expect(page.getByTestId('test-tab-0')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('test-tab-1').click();
  await expect(page.getByTestId('test-tab-1')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('test-tab-1')).toHaveAttribute('tabindex', '0');
  await expect(page.getByTestId('test-tab-0')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByTestId('test-tab-0')).toHaveAttribute('tabindex', '-1');
  await expect(page.locator('#test-panel-1')).toBeVisible();
  await expect(page.locator('#test-panel-0')).toBeHidden();
  await expectPlaying(page);
  await expectReady(page);

  await page.getByTestId('test-button').click();
  await expectPlaying(page);
  await expectReady(page);

  await page.getByTestId('test-toast-trigger').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Patch saved to this device.');
  await expectPlaying(page);
  await expectReady(page);
  await page.getByTestId('toast-dismiss').click();
  await expect(toast).toBeHidden();
});

test('mutate changes hash and name, marks unsaved, and does not autoplay', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const hashBefore = await page.evaluate(() => location.hash);
  const nameBefore = ((await page.getByTestId('patch-name').textContent()) ?? '').trim();

  await page.getByTestId('mutate').click();
  await expect(page.getByTestId('mutate')).toBeEnabled();
  const hashAfter = await page.evaluate(() => location.hash);
  expect(hashAfter).toMatch(/^#patch=/);
  expect(hashAfter).not.toBe(hashBefore);
  const nameAfter = ((await page.getByTestId('patch-name').textContent()) ?? '').trim();
  expect(nameAfter).not.toBe(nameBefore);
  expect(nameAfter.length).toBeGreaterThan(0);
  await expect(page.locator('#save-state')).toHaveText('Unsaved changes');
  await expect(page.getByTestId('status')).toHaveText('Mutated patch ready. Press Space to hear it.');
  await page.waitForTimeout(220);
  await expect(page.getByTestId('status')).not.toContainText('Playing');

  const readout = ((await page.locator('#freq-value').textContent()) ?? '').trim();
  expect(readout).toMatch(/^\d+ Hz$/);
  const duration = ((await page.locator('#scope-duration').textContent()) ?? '').trim();
  expect(duration).toMatch(/^\d+ ms$/);
});

test('save form validates, persists presets across reload, and deletes them', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });

  await page.getByTestId('save-preset').click();
  await expect(page.locator('#save-error')).toBeVisible();
  await expect(page.locator('#save-error')).toContainText(/Enter a preset name/i);
  await expect(page.getByTestId('save-name')).toHaveAttribute('aria-invalid', 'true');

  await page.getByTestId('save-name').fill('My Tap');
  await page.getByTestId('save-preset').click();
  await expect(page.locator('#save-error')).toBeHidden();
  await expect(page.getByTestId('save-name')).toHaveValue('');
  const savedButton = page.locator('[data-testid^="saved-preset-"]').filter({ hasText: 'My Tap' });
  await expect(savedButton).toBeVisible();
  await expect(page.getByTestId('status')).toContainText(/Saved My Tap/i);

  const stored = await page.evaluate(() => localStorage.getItem('tock.presets.v1'));
  expect(stored).toBeTruthy();
  const parsed = JSON.parse(stored ?? '[]') as Array<{ name: string; patch: { name: string } }>;
  expect(parsed.some((entry) => entry.name === 'My Tap' && entry.patch.name === 'My Tap')).toBe(true);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('patch-name')).toHaveText('My Tap');
  const savedAfterReload = page
    .locator('[data-testid^="saved-preset-"]')
    .filter({ hasText: 'My Tap' });
  await expect(savedAfterReload).toBeVisible();

  const savedTestId = await savedAfterReload.getAttribute('data-testid');
  expect(savedTestId).toMatch(/^saved-preset-/);
  const id = savedTestId?.replace('saved-preset-', '') ?? '';
  await page.getByTestId(`delete-preset-${id}`).click();
  await expect(savedAfterReload).toHaveCount(0);
  const afterDelete = await page.evaluate(() => localStorage.getItem('tock.presets.v1'));
  const parsedAfter = JSON.parse(afterDelete ?? '[]') as Array<{ name: string }>;
  expect(parsedAfter.some((entry) => entry.name === 'My Tap')).toBe(false);
});

test('storage failures show a readable status and keep the studio usable', async ({
  page,
  baseURL,
}) => {
  const issues = collectIssues(page, baseURL ?? 'http://127.0.0.1:4173');
  await page.addInitScript(() => {
    Storage.prototype.getItem = function getItem(): string | null {
      throw new DOMException('Blocked by test', 'SecurityError');
    };
    Storage.prototype.setItem = function setItem(): void {
      throw new DOMException('Quota exceeded by test', 'QuotaExceededError');
    };
  });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('status')).toContainText(/Saved presets could not be read/i);
  await expect(page.getByTestId('play-trigger')).toBeVisible();
  await page.getByTestId('play-trigger').click();
  await expectPlaying(page);
  await setRange(page, 'control-freq', '900');
  await expect(page.locator('#freq-value')).toHaveText('900 Hz');
  expect(issues.errors).toEqual([]);
});

test('320px viewport and reduced motion load without overflow or errors', async ({
  page,
  baseURL,
}) => {
  const issues = collectIssues(page, baseURL ?? 'http://127.0.0.1:4173');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });

  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('play-trigger')).toBeVisible();
  await expect(page.getByTestId('control-freq')).toBeVisible();
  await expect(page.getByTestId('save-name')).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('status')).toHaveText('Ready');
  await page.getByTestId('play-trigger').click();
  await expectPlaying(page);
  await expectReady(page);
  const reducedOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(reducedOverflow).toBeLessThanOrEqual(1);
  expect(issues.errors).toEqual([]);
});

test('copy link copies the URL with hash and a fresh page loads it without autoplay', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await page.getByTestId('preset-success-chime').click();
  await expect(page.getByTestId('patch-name')).toHaveText('Success Chime');
  const expectedFreq = await page.getByTestId('control-freq').inputValue();
  const currentUrl = page.url();
  expect(currentUrl).toContain('#patch=');

  await page.getByTestId('copy-link').click();
  await expect(page.getByTestId('status')).toHaveText('Link copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(currentUrl);

  const fresh = await context.newPage();
  const issues = collectIssues(fresh, baseURL ?? 'http://127.0.0.1:4173');
  await fresh.goto(copied, { waitUntil: 'networkidle' });
  await expect(fresh.getByTestId('patch-name')).toHaveText('Success Chime');
  await expect(fresh.getByTestId('control-freq')).toHaveValue(expectedFreq);
  await expect(fresh.getByTestId('status')).toHaveText('Shared patch loaded. Press Space to hear it.');
  await fresh.waitForTimeout(300);
  await expect(fresh.getByTestId('status')).not.toContainText('Playing');
  expect(issues.errors).toEqual([]);
  await fresh.close();
});

test('invalid hash falls back with recovery text and hashchange loads without autoplay', async ({
  page,
  context,
  baseURL,
}) => {
  const issues = collectIssues(page, baseURL ?? 'http://127.0.0.1:4173');
  await page.goto('/studio/#patch=%%%', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('patch-name')).toHaveText('Soft Tap');
  await expect(page.getByTestId('status')).toContainText('That shared link was not valid');
  await expect(page.getByTestId('status')).toContainText('Pick a preset or copy a new link');
  await expect(page.getByTestId('status')).toHaveAttribute('data-kind', 'error');

  const helper = await context.newPage();
  await helper.goto('/studio/', { waitUntil: 'networkidle' });
  await helper.getByTestId('preset-success-chime').click();
  await expect(helper.getByTestId('patch-name')).toHaveText('Success Chime');
  const validHash = await helper.evaluate(() => location.hash);
  const helperFreq = await helper.getByTestId('control-freq').inputValue();
  await helper.close();
  expect(validHash).toMatch(/^#patch=/);

  await page.evaluate((hash) => {
    location.hash = hash;
  }, validHash);
  await expect(page.getByTestId('patch-name')).toHaveText('Success Chime');
  await expect(page.getByTestId('control-freq')).toHaveValue(helperFreq);
  await expect(page.getByTestId('status')).toHaveText('Shared patch loaded. Press Space to hear it.');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('status')).not.toContainText('Playing');
  expect(issues.errors).toEqual([]);
});

test('download .wav emits a RIFF/WAVE file and updates export status', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-wav').click();
  const download = await downloadPromise;
  const filename = download.suggestedFilename();
  expect(filename).toMatch(/^tock-.+-\d+ms\.wav$/);
  const path = await download.path();
  expect(path).toBeTruthy();
  const buffer = readFileSync(path ?? '');
  expect(buffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(buffer.subarray(8, 12).toString('ascii')).toBe('WAVE');
  await expect(page.getByTestId('export-status')).toContainText(`Downloaded ${filename}`);
  await expect(page.getByTestId('download-wav')).toBeEnabled();
  await expect(page.getByTestId('download-wav')).toHaveText('Download .wav');
});

test('copy snippet copies the preview code and shows Copied briefly', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const previewText = ((await page.getByTestId('snippet-preview').textContent()) ?? '').trim();
  expect(previewText).toContain('export function playTock(');

  await page.getByTestId('copy-snippet').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('export function playTock(');
  expect(copied.trim()).toBe(previewText);
  const button = page.getByTestId('copy-snippet');
  await expect(button).toHaveText('Copied');
  await expect(page.getByTestId('export-status')).toHaveText('TypeScript snippet copied.');
  await expect(button).toHaveText('Copy code', { timeout: 3000 });
});

test('toast auto-dismisses after its timer', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await page.getByTestId('test-toast-trigger').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Patch saved to this device.');
  await expect(toast).toBeHidden({ timeout: 4000 });
});

test('24 saved preset cap shows a recovery message and keeps the studio usable', async ({
  page,
}) => {
  const basePatch = {
    version: 1,
    name: 'Seed',
    osc: { wave: 'triangle', level: 0.6 },
    noise: { level: 0.3, decayMs: 40 },
    pitch: { freq: 420, dropSemitones: -6, timeMs: 18 },
    filter: { type: 'lowpass', cutoff: 3000, q: 1 },
    amp: { attackMs: 2, decayMs: 80, releaseMs: 30 },
    lengthMs: 120,
    gain: 0.3,
    seed: 1234,
  };
  const entries = Array.from({ length: 24 }, (_, index) => ({
    id: `seed-${index}`,
    name: `Seed ${index}`,
    patch: { ...basePatch, name: `Seed ${index}` },
    updatedAt: Date.now() + index,
  }));
  await page.addInitScript((saved) => {
    localStorage.setItem('tock.presets.v1', JSON.stringify(saved));
  }, entries);
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-testid^="saved-preset-"]')).toHaveCount(24);

  await page.getByTestId('save-name').fill('Overflow Tap');
  await page.getByTestId('save-preset').click();
  await expect(page.locator('#save-error')).toBeVisible();
  await expect(page.locator('#save-error')).toContainText(/limit|Delete a saved preset/i);
  await expect(page.getByTestId('status')).toContainText(/limit|Delete a saved preset/i);
  await expect(page.locator('[data-testid^="saved-preset-"]')).toHaveCount(24);
  await page.getByTestId('play-trigger').click();
  await expectPlaying(page);
  await expectReady(page);
  await setRange(page, 'control-freq', '880');
  await expect(page.locator('#freq-value')).toHaveText('880 Hz');
});

test('40-char saved name and 600ms length do not overflow at 320px', async ({ page }) => {
  const longName = 'W'.repeat(40);
  const patch = {
    version: 1,
    name: longName,
    osc: { wave: 'sawtooth', level: 0.5 },
    noise: { level: 0.4, decayMs: 120 },
    pitch: { freq: 1800, dropSemitones: -12, timeMs: 40 },
    filter: { type: 'bandpass', cutoff: 6000, q: 4 },
    amp: { attackMs: 10, decayMs: 300, releaseMs: 120 },
    lengthMs: 600,
    gain: 0.45,
    seed: 987654,
  };
  await page.addInitScript((entry) => {
    localStorage.setItem('tock.presets.v1', JSON.stringify([entry]));
  }, { id: 'long-preset', name: longName, patch, updatedAt: Date.now() });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('saved-preset-long-preset')).toBeVisible();
  await page.getByTestId('saved-preset-long-preset').click();
  await expect(page.getByTestId('patch-name')).toHaveText(longName);
  await expect(page.locator('#scope-duration')).toHaveText('600 ms');
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
});
