import { test, expect, type Page } from '@playwright/test';
import { patchFromHash } from '../src/audio/patch';

test.setTimeout(60_000);

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function setRange(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
}

test('prewarm creates one AudioContext on pointerdown without scheduling audio', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __ctxCount: number; __oscCount: number };
    w.__ctxCount = 0;
    w.__oscCount = 0;
    const Original = window.AudioContext;
    if (Original) {
      class CountingContext extends Original {
        constructor(options?: AudioContextOptions) {
          super(options);
          w.__ctxCount += 1;
        }
      }
      window.AudioContext = CountingContext;
    }
    const originalStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number): void {
      if (!(this.context instanceof OfflineAudioContext)) {
        w.__oscCount += 1;
      }
      return originalStart.call(this, when);
    };
  });

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const counts = async () =>
    page.evaluate(() => {
      const w = window as unknown as { __ctxCount: number; __oscCount: number };
      return { ctxCount: w.__ctxCount, oscCount: w.__oscCount };
    });
  let current = await counts();
  expect(current.ctxCount).toBe(0);
  expect(current.oscCount).toBe(0);

  await page.getByTestId('play-trigger').evaluate((element) => {
    element.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }),
    );
  });
  await page.waitForTimeout(120);
  current = await counts();
  expect(current.ctxCount).toBe(1);
  expect(current.oscCount).toBe(0);

  await page.getByTestId('play-trigger').click();
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  current = await counts();
  expect(current.oscCount).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');

  await page.getByTestId('play-trigger').click();
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  current = await counts();
  expect(current.ctxCount).toBe(1);
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');
  expect(errors).toEqual([]);
});

test('hash writer throttles rapid slider edits, flushes on change and Copy link', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const w = window as unknown as { __replaceCount: number };
    w.__replaceCount = 0;
    const original = History.prototype.replaceState;
    History.prototype.replaceState = function (
      this: History,
      ...args: Parameters<History['replaceState']>
    ): void {
      w.__replaceCount += 1;
      return original.apply(this, args);
    };
  });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const historyBefore = await page.evaluate(() => history.length);

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    for (let i = 0; i < 180; i += 1) {
      input.value = String(200 + i * 10);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.waitForTimeout(350);
  const replaceCount = await page.evaluate(
    () => (window as unknown as { __replaceCount: number }).__replaceCount,
  );
  expect(replaceCount).toBeGreaterThanOrEqual(1);
  expect(replaceCount).toBeLessThanOrEqual(10);

  const parsed = await page.evaluate(() => ({
    hash: location.hash,
    value: Number((document.querySelector('[data-testid="control-freq"]') as HTMLInputElement).value),
  }));
  const patch = patchFromHash(parsed.hash);
  expect(patch).not.toBeNull();
  expect(parsed.value).toBe(1990);
  expect(patch?.pitch.freq).toBe(parsed.value);

  await page.getByTestId('copy-link').click();
  const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiedUrl).toBe(page.url());
  const copiedPatch = patchFromHash(new URL(copiedUrl).hash);
  expect(copiedPatch?.pitch.freq).toBe(1990);

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    input.value = '700';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByTestId('copy-link').click();
  const flushedUrl = await page.evaluate(() => navigator.clipboard.readText());
  const flushedPatch = patchFromHash(new URL(flushedUrl).hash);
  expect(flushedPatch?.pitch.freq).toBe(700);

  const historyAfter = await page.evaluate(() => history.length);
  expect(historyAfter).toBe(historyBefore);
});

test('prefs persist monitor mute, volume, and Space preference across reloads', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/studio/', { waitUntil: 'networkidle' });

  const mute = page.getByTestId('preview-mute');
  const volume = page.getByTestId('preview-volume');
  const volumeValue = page.locator('#preview-volume-value');
  const space = page.getByTestId('space-toggle');

  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect(mute).toHaveText('Mute');
  await expect(volume).toHaveValue('1');
  await expect(volumeValue).toHaveText('100%');
  await expect(space).toBeChecked();

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(mute).toHaveText('Unmute');
  let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tock.prefs.v1') ?? '{}'));
  expect(stored.previewMuted).toBe(true);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('preview-mute')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('preview-mute')).toHaveText('Unmute');

  await setRange(page, 'preview-volume', '0.4');
  await expect(page.locator('#preview-volume-value')).toHaveText('40%');
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tock.prefs.v1') ?? '{}'));
  expect(stored.previewVolume).toBe(0.4);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('preview-volume')).toHaveValue('0.4');
  await expect(page.locator('#preview-volume-value')).toHaveText('40%');

  await page.getByTestId('space-toggle').uncheck();
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tock.prefs.v1') ?? '{}'));
  expect(stored.spacePlays).toBe(false);

  const disabledDefaultPrevented = await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const event = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(disabledDefaultPrevented).toBe(false);
  await page.waitForTimeout(150);
  await expect(page.getByTestId('status')).not.toContainText('Playing');

  await page.getByTestId('play-trigger').click();
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');

  await page.getByTestId('space-toggle').check();
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tock.prefs.v1') ?? '{}'));
  expect(stored.spacePlays).toBe(true);
  const enabledDefaultPrevented = await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const event = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(enabledDefaultPrevented).toBe(true);
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  expect(errors).toEqual([]);
});

test('sticky transport appears on mobile scroll, clears desktop, and avoids covering exports', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const transport = page.getByTestId('sticky-transport');
  await expect(transport).toBeHidden();

  await page.getByTestId('control-freq').scrollIntoViewIfNeeded();
  await expect(transport).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/has-transport/);
  await expect(page.getByTestId('sticky-patch-name')).toHaveText('Soft Tap');

  await page.getByTestId('sticky-play').click();
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('control-freq').scrollIntoViewIfNeeded();
  await expect(transport).toBeHidden();

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByTestId('sticky-transport')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/has-transport/);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(100);

  const positions = await page.evaluate(() => {
    const transportRect = document
      .querySelector('[data-testid="sticky-transport"]')!
      .getBoundingClientRect();
    const ids = ['download-wav', 'copy-snippet', 'snippet-preview'];
    return {
      transportTop: transportRect.top,
      items: ids.map((id) => {
        const rect = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { id, bottom: rect.bottom };
      }),
    };
  });
  for (const item of positions.items) {
    expect(item.bottom, `${item.id} clear of transport`).toBeLessThanOrEqual(
      positions.transportTop + 2,
    );
  }
  await expectNoOverflow(page);
});

test('render cache reuses peak render for the first WAV download', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __offlineCount: number };
    w.__offlineCount = 0;
    const original = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = function (
      this: OfflineAudioContext,
    ): Promise<AudioBuffer> {
      w.__offlineCount += 1;
      return original.call(this);
    };
  });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expect(page.locator('#scope-peak')).toHaveText(/dBFS/, { timeout: 4000 });
  await page.waitForTimeout(300);
  const offlineCount = async () =>
    page.evaluate(() => (window as unknown as { __offlineCount: number }).__offlineCount);
  const firstCount = await offlineCount();
  expect(firstCount).toBeGreaterThanOrEqual(1);

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-wav').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.wav$/);
  await page.waitForTimeout(150);
  expect(await offlineCount()).toBe(firstCount);

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    input.value = '900';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(offlineCount, { timeout: 4000 }).toBeGreaterThan(firstCount);
  const beforeSecondDownload = await offlineCount();

  const secondDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-wav').click();
  await secondDownloadPromise;
  await page.waitForTimeout(150);
  expect(await offlineCount()).toBe(beforeSecondDownload);
});

test('narrow viewports fit new controls and the shortcuts dialog stays in view', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expectNoOverflow(page);

  const wideTargets = ['undo', 'shortcuts-button', 'preset-search', 'export-format-agent', 'download-wav'];
  for (const testId of wideTargets) {
    const locator = page.getByTestId(testId);
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
    const rect = await locator.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    });
    expect(rect.left, `${testId} left`).toBeGreaterThanOrEqual(-1);
    expect(rect.right, `${testId} right`).toBeLessThanOrEqual(721);
    expect(rect.top, `${testId} top`).toBeGreaterThanOrEqual(-1);
    expect(rect.bottom, `${testId} bottom`).toBeLessThanOrEqual(451);
  }

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await expectNoOverflow(page);

  const selectors = [
    '[data-testid="undo"]',
    '[data-testid="redo"]',
    '[data-testid="revert"]',
    '[data-testid="compare-set"]',
    '[data-testid="compare-toggle"]',
    '[data-testid="shortcuts-button"]',
    '[data-testid="mutate"]',
    '[data-testid="preview-mute"]',
    '[data-testid="preview-volume"]',
    '[data-testid="space-toggle"]',
    '[data-testid="preset-search"]',
    '[data-testid="preset-set-filter"]',
    '[data-testid="preset-category-filter"]',
    '.export-tab',
  ];
  for (const selector of selectors) {
    const locator = page.locator(selector);
    const count = await locator.count();
    expect(count, selector).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const item = locator.nth(i);
      await item.scrollIntoViewIfNeeded();
      const rect = await item.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right };
      });
      expect(rect.left, `${selector}[${i}] left`).toBeGreaterThanOrEqual(-1);
      expect(rect.right, `${selector}[${i}] right`).toBeLessThanOrEqual(321);
    }
  }

  await page.getByTestId('shortcuts-button').scrollIntoViewIfNeeded();
  await page.getByTestId('shortcuts-button').click();
  const dialog = page.getByTestId('shortcuts-dialog');
  await expect(dialog).toBeVisible();
  const dialogRect = await dialog.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  });
  expect(dialogRect.left).toBeGreaterThanOrEqual(-1);
  expect(dialogRect.right).toBeLessThanOrEqual(321);
  expect(dialogRect.top).toBeGreaterThanOrEqual(-1);
  expect(dialogRect.bottom).toBeLessThanOrEqual(701);

  const close = page.getByTestId('shortcuts-close');
  await expect(close).toBeVisible();
  const closeRect = await close.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  });
  expect(closeRect.left).toBeGreaterThanOrEqual(-1);
  expect(closeRect.right).toBeLessThanOrEqual(321);
  expect(closeRect.top).toBeGreaterThanOrEqual(-1);
  expect(closeRect.bottom).toBeLessThanOrEqual(701);
  await close.click();
  await expect(dialog).toBeHidden();
});

async function blurActive(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
}

async function freqFromHash(page: Page): Promise<number | null> {
  const hash = await page.evaluate(() => location.hash);
  return patchFromHash(hash)?.pitch.freq ?? null;
}

test('undo and redo coalesce slider edits, update hash, and preserve native text undo', async ({
  page,
}) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const freq = page.getByTestId('control-freq');
  const freqValue = page.locator('#freq-value');
  const undo = page.getByTestId('undo');
  const redo = page.getByTestId('redo');
  await expect(freq).toHaveValue('420');

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    for (const value of ['500', '600', '700', '800', '900']) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(freq).toHaveValue('900');
  await expect(freqValue).toHaveText('900 Hz');
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();
  await expect.poll(async () => freqFromHash(page)).toBe(900);

  await undo.click();
  await expect(freq).toHaveValue('420');
  await expect(freqValue).toHaveText('420 Hz');
  await expect.poll(async () => freqFromHash(page)).toBe(420);
  await expect(redo).toBeEnabled();
  await expect(undo).toBeDisabled();

  await redo.click();
  await expect(freq).toHaveValue('900');
  await expect(freqValue).toHaveText('900 Hz');
  await expect.poll(async () => freqFromHash(page)).toBe(900);
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();

  await blurActive(page);
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(`${modifier}+z`);
  await expect(freq).toHaveValue('420');
  await page.keyboard.press(`Shift+${modifier}+z`);
  await expect(freq).toHaveValue('900');

  const saveName = page.getByTestId('save-name');
  await saveName.focus();
  await page.keyboard.type('undo note');
  const disabledBefore = await undo.isDisabled();
  await page.keyboard.press(`${modifier}+z`);
  await expect(freq).toHaveValue('900');
  expect(await undo.isDisabled()).toBe(disabledBefore);
});

test('revert restores the baseline, stays undoable, and runs from the R shortcut', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const freq = page.getByTestId('control-freq');
  const revert = page.getByTestId('revert');
  const undo = page.getByTestId('undo');

  await page.getByTestId('preset-mechanical-click').click();
  await expect(freq).toHaveValue('1800');
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');

  await setRange(page, 'control-freq', '1200');
  await freq.evaluate((element) => element.dispatchEvent(new Event('change', { bubbles: true })));
  await expect(freq).toHaveValue('1200');
  await expect(revert).toBeEnabled();

  await revert.click();
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect(freq).toHaveValue('1800');
  await expect(revert).toBeDisabled();
  await expect(page.getByTestId('status')).toHaveText('Reverted to Mechanical Click.');
  await expect(undo).toBeEnabled();

  await undo.click();
  await expect(freq).toHaveValue('1200');
  await expect(revert).toBeEnabled();

  await blurActive(page);
  await page.keyboard.press('r');
  await expect(freq).toHaveValue('1800');
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect(revert).toBeDisabled();
});

test('A/B compare stores and swaps patches without autoplay', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const freq = page.getByTestId('control-freq');
  const toggle = page.getByTestId('compare-toggle');
  const state = page.getByTestId('compare-state');

  await setRange(page, 'control-freq', '1000');
  await freq.evaluate((element) => element.dispatchEvent(new Event('change', { bubbles: true })));
  await expect(freq).toHaveValue('1000');

  await page.getByTestId('compare-set').click();
  await expect(state).toHaveText('A/B ready');
  await expect(toggle).toBeEnabled();
  await expect(page.getByTestId('status')).toHaveText('B saved for comparison.');

  await setRange(page, 'control-freq', '600');
  await freq.evaluate((element) => element.dispatchEvent(new Event('change', { bubbles: true })));
  await expect(freq).toHaveValue('600');

  await toggle.click();
  await expect(freq).toHaveValue('1000');
  await expect(state).toHaveText('Showing B');
  await expect(page.getByTestId('status')).toHaveText('Showing B.');
  await page.waitForTimeout(150);
  await expect(page.getByTestId('status')).not.toContainText('Playing');

  await toggle.click();
  await expect(freq).toHaveValue('600');
  await expect(state).toHaveText('A/B ready');
  await expect(page.getByTestId('status')).toHaveText('Showing A.');
});

test('preset filters, search, empty state, and active preset info work without autoplay', async ({
  page,
}) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const buttons = page.locator('#starter-presets .preset-btn');
  const count = page.getByTestId('preset-count');
  const empty = page.getByTestId('preset-empty');
  const search = page.getByTestId('preset-search');
  const setFilter = page.getByTestId('preset-set-filter');
  const categoryFilter = page.getByTestId('preset-category-filter');
  const hashBefore = await page.evaluate(() => location.hash);

  await expect(buttons).toHaveCount(16);
  await expect(count).toHaveText('16 presets');
  await expect(page.getByTestId('preset-copy-tick')).toBeVisible();
  await expect(page.getByTestId('preset-message-drop')).toBeVisible();
  await expect(page.getByTestId('preset-active-blurb')).toContainText('soft wood and paper tap');
  await expect(page.getByTestId('preset-use-when')).toBeVisible();
  await expect(page.getByTestId('preset-use-when')).toContainText('small confirmations');

  await setFilter.selectOption('everyday');
  await expect(buttons).toHaveCount(8);
  await expect(page.getByTestId('preset-soft-tap')).toHaveCount(0);
  await expect(page.getByTestId('preset-copy-tick')).toBeVisible();
  await expect(count).toHaveText('8 of 16 presets');
  await expect(page.getByTestId('patch-name')).toHaveText('Soft Tap');
  await expect(page.getByTestId('status')).not.toContainText('Playing');
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);

  await categoryFilter.selectOption('alert');
  await expect(buttons).toHaveCount(2);
  await expect(page.getByTestId('preset-warning-tap')).toBeVisible();
  await expect(page.getByTestId('preset-message-drop')).toBeVisible();
  await expect(count).toHaveText('2 of 16 presets');

  await search.fill('message');
  await expect(buttons).toHaveCount(1);
  await expect(page.getByTestId('preset-message-drop')).toBeVisible();
  await expect(count).toHaveText('1 of 16 presets');

  await search.fill('zzzz');
  await expect(empty).toBeVisible();
  await expect(count).toHaveText('0 of 16 presets');

  await page.getByTestId('preset-clear-filters').click();
  await expect(search).toHaveValue('');
  await expect(setFilter).toHaveValue('all');
  await expect(categoryFilter).toHaveValue('all');
  await expect(empty).toBeHidden();
  await expect(count).toHaveText('16 presets');
  await expect(buttons).toHaveCount(16);
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);

  await page.getByTestId('preset-copy-tick').click();
  await expect(page.getByTestId('preset-active-blurb')).not.toContainText('soft wood and paper tap');
  await expect(page.getByTestId('preset-use-when')).toBeVisible();
  await expect(page.locator('[data-testid="preset-copy-tick"] .preset-btn__meta')).toContainText(
    'Feedback',
  );

  await setRange(page, 'control-freq', '932');
  await expect(page.getByTestId('preset-active-blurb')).toContainText('Custom patch. Tune it');
  await expect(page.getByTestId('preset-use-when')).toBeHidden();
});

test('export tabs render each format and copy the selected text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const preview = page.getByTestId('snippet-preview');
  const hint = page.getByTestId('export-format-hint');
  const helper = page.getByTestId('snippet-help');
  const copy = page.getByTestId('copy-snippet');
  const status = page.getByTestId('export-status');
  const tabs = page.locator('.export-tab');

  await expect(tabs).toHaveCount(5);
  await expect(page.getByTestId('export-format-function')).toHaveAttribute('aria-selected', 'true');
  await expect(preview).toContainText('export function playTock(');
  await expect(hint).toHaveText('A compact playTock(ctx, when) function.');
  await expect(helper).toHaveText('Read-only. Copy for a dependency-free playback function.');
  await expect(copy).toHaveText('Copy code');

  await page.getByTestId('export-format-vanilla').click();
  await expect(page.getByTestId('export-format-vanilla')).toHaveAttribute('aria-selected', 'true');
  await expect(preview).toContainText('unlockTock');
  await expect(preview).toContainText('playTockNow');
  await expect(copy).toHaveText('Copy code');

  await page.getByTestId('export-format-autowire').click();
  await expect(preview).toContainText('bindTock');
  await expect(preview).toContainText('data-tock');
  await expect(copy).toHaveText('Copy code');

  await page.getByTestId('export-format-agent').click();
  await expect(preview).toContainText('export function bindTock(');
  await expect(preview).toContainText('useEffect');
  await expect(preview).toContainText('not every click');
  await expect(preview).toContainText('data-tock');
  await expect(hint).toHaveText(
    'A ready-to-paste brief with the code and wiring rules for your coding agent.',
  );
  await expect(helper).toHaveText('Read-only. Copy this brief into your coding agent.');
  await expect(copy).toHaveText('Copy prompt');
  const previewAgent = ((await preview.textContent()) ?? '').trim();
  await copy.click();
  const agentClipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(agentClipboard.trim()).toBe(previewAgent);
  await expect(copy).toHaveText('Copied');
  await expect(status).toHaveText('Agent prompt copied.');
  await expect(copy).toHaveText('Copy prompt', { timeout: 3000 });

  await page.getByTestId('export-format-json').click();
  const jsonText = ((await preview.textContent()) ?? '').trim();
  expect(JSON.parse(jsonText).name).toBe('Soft Tap');
  await expect(helper).toHaveText('Read-only. Copy this patch into your own runtime or backup.');
  await expect(copy).toHaveText('Copy JSON');
  await copy.click();
  const jsonClipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(jsonClipboard).name).toBe('Soft Tap');
  await expect(status).toHaveText('Patch JSON copied.');
  await expect(copy).toHaveText('Copy JSON', { timeout: 3000 });

  const tabFunction = page.getByTestId('export-format-function');
  await tabFunction.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('export-format-vanilla')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('export-format-vanilla')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByTestId('export-format-json')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('export-format-json')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabFunction).toHaveAttribute('aria-selected', 'true');
  await expect(tabFunction).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('export-format-json')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('export-format-json')).toBeFocused();

  await tabFunction.click();
  await expect(helper).toHaveText('Read-only. Copy for a dependency-free playback function.');
  await setRange(page, 'control-freq', '932');
  await expect(preview).toContainText('932');
});

test('shortcuts dialog and keyboard shortcuts respect focus and modal state', async ({ page }) => {
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('shortcuts-dialog');
  const shortcutsButton = page.getByTestId('shortcuts-button');

  await shortcutsButton.click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('shortcuts-close').click();
  await expect(dialog).toBeHidden();
  await expect(shortcutsButton).toBeFocused();

  await blurActive(page);
  await page.keyboard.press('Shift+/');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await blurActive(page);
  await page.keyboard.press('2');
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect(page.getByTestId('control-freq')).toHaveValue('1800');
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toMatch(
    /^Playing \d+ ms$/,
  );
  await expect.poll(async () => ((await page.getByTestId('status').textContent()) ?? '').trim()).toBe('Ready');

  await blurActive(page);
  const nameBeforeMutate = ((await page.getByTestId('patch-name').textContent()) ?? '').trim();
  const hashBeforeMutate = await page.evaluate(() => location.hash);
  await page.keyboard.press('m');
  await expect
    .poll(async () => ((await page.getByTestId('patch-name').textContent()) ?? '').trim())
    .not.toBe(nameBeforeMutate);
  expect(await page.evaluate(() => location.hash)).not.toBe(hashBeforeMutate);

  await blurActive(page);
  await page.keyboard.press('r');
  await expect(page.getByTestId('patch-name')).toHaveText('Mechanical Click');
  await expect(page.getByTestId('control-freq')).toHaveValue('1800');

  await blurActive(page);
  const nameBeforeDialog = ((await page.getByTestId('patch-name').textContent()) ?? '').trim();
  const hashBeforeDialog = await page.evaluate(() => location.hash);
  await page.keyboard.press('Shift+/');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('m');
  await page.waitForTimeout(100);
  expect(((await page.getByTestId('patch-name').textContent()) ?? '').trim()).toBe(nameBeforeDialog);
  expect(await page.evaluate(() => location.hash)).toBe(hashBeforeDialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
