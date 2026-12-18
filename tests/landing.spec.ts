import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const STATION_ORDER = ['arrival', 'tap', 'switch', 'chime', 'thud', 'export'] as const;
type StationId = (typeof STATION_ORDER)[number];

const STATION_RANGES: Record<StationId, [number, number]> = {
  arrival: [0, 0.08],
  tap: [0.08, 0.26],
  switch: [0.26, 0.42],
  chime: [0.42, 0.54],
  thud: [0.54, 0.82],
  export: [0.82, 1],
};

const STATION_LABELS: Record<StationId, string> = {
  arrival: 'Arrival',
  tap: 'Tap',
  switch: 'Switch',
  chime: 'Chime',
  thud: 'Thud',
  export: 'Export',
};

const STATION_PATCHES: Record<StationId, string> = {
  arrival: 'Soft Tap',
  tap: 'Soft Tap',
  switch: 'Toggle On',
  chime: 'Success Chime',
  thud: 'Error Thud',
  export: 'Error Thud',
};

function collectIssues(page: Page, baseURL: string | undefined) {
  const errors: string[] = [];
  const external: string[] = [];
  const baseOrigin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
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

async function installAudioContextCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as unknown as { __ctxCount?: number };
    holder.__ctxCount = 0;
    const Original = window.AudioContext;
    if (typeof Original === 'function') {
      class CountingAudioContext extends Original {
        constructor(options?: AudioContextOptions) {
          super(options);
          holder.__ctxCount = (holder.__ctxCount ?? 0) + 1;
        }
      }
      window.AudioContext = CountingAudioContext;
    }
  });
}

async function audioContextCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __ctxCount?: number }).__ctxCount ?? 0);
}

async function waitForActLayout(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    return Boolean(act && act.offsetHeight > window.innerHeight * 2);
  });
}

async function scrollToStation(page: Page, id: StationId, frac = 0.5): Promise<void> {
  await waitForActLayout(page);
  const [start, end] = STATION_RANGES[id];
  const p = start + (end - start) * frac;
  await page.evaluate((progress) => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    if (!act) {
      throw new Error('Missing landing act.');
    }
    const top = act.getBoundingClientRect().top + window.scrollY;
    const total = act.offsetHeight - window.innerHeight;
    window.scrollTo(0, top + total * progress);
  }, p);
  await expect(page.getByTestId(`landing-station-${id}`)).toHaveAttribute('data-active', 'true');
}

async function clickInPlace(page: Page, locator: Locator, label = 'control'): Promise<void> {
  await expect(locator).toBeVisible();
  await expect(locator).toBeEnabled();
  const box = await locator.boundingBox();
  expect(box, `${label} has a bounding box`).not.toBeNull();
  if (!box) {
    return;
  }
  const viewport = page.viewportSize();
  expect(viewport, 'viewport size is available').not.toBeNull();
  if (!viewport) {
    return;
  }
  expect(box.x, `${label} left`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${label} top`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(viewport.height);
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  expect(centerX, `${label} center x`).toBeGreaterThanOrEqual(0);
  expect(centerX, `${label} center x`).toBeLessThanOrEqual(viewport.width);
  expect(centerY, `${label} center y`).toBeGreaterThanOrEqual(0);
  expect(centerY, `${label} center y`).toBeLessThanOrEqual(viewport.height);
  await page.mouse.click(centerX, centerY);
}

async function statusText(page: Page): Promise<string> {
  return ((await page.getByTestId('landing-status').textContent()) ?? '').trim();
}

async function expectPlaying(page: Page): Promise<void> {
  await expect.poll(() => statusText(page), { timeout: 3000 }).toMatch(/^Playing \d+ ms$/);
}

async function expectReady(page: Page): Promise<void> {
  await expect.poll(() => statusText(page), { timeout: 3000 }).toBe('Ready');
}

async function canvasColorCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="landing-scope"]');
    if (!canvas) {
      return 0;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx || canvas.width === 0 || canvas.height === 0) {
      return 0;
    }
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      colors.add((r << 16) | (g << 8) | b);
    }
    return colors.size;
  });
}

test('landing loads quiet: one h1, no audio context before gesture, scroll never plays', async ({
  page,
  baseURL,
}) => {
  const { errors, external } = collectIssues(page, baseURL);
  await installAudioContextCounter(page);
  await page.goto('/', { waitUntil: 'networkidle' });

  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveCount(1);
  await expect(h1).toContainText('UI sounds');
  await expect(h1).toContainText('shaped on the bench');
  await expect(page.getByTestId('landing-open-studio')).toBeInViewport();
  await expect(page.getByTestId('landing-hero-play')).toBeInViewport();
  await expect(page.getByTestId('landing-trigger')).toBeVisible();
  await expect(page.getByTestId('landing-status')).toHaveText('Ready');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Soft Tap');
  await expect(page.getByTestId('landing-station-arrival')).toHaveAttribute('data-active', 'true');
  expect(await audioContextCount(page)).toBe(0);

  for (const id of STATION_ORDER) {
    await scrollToStation(page, id);
    await expect(page.getByTestId('landing-status')).toHaveText('Ready');
    expect(await audioContextCount(page)).toBe(0);
  }

  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('scrolling maps stations to patches, readouts, label, progress, and scope', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });

  for (const id of STATION_ORDER) {
    await scrollToStation(page, id);
    await expect(page.getByTestId(`landing-station-${id}`)).toHaveAttribute('data-active', 'true');
    for (const other of STATION_ORDER) {
      if (other !== id) {
        await expect(page.getByTestId(`landing-station-${other}`)).toHaveAttribute(
          'data-active',
          'false',
        );
      }
    }
    await expect(page.getByTestId('landing-station-label')).toHaveText(STATION_LABELS[id]);
    await expect(page.getByTestId('landing-patch-name')).toHaveText(STATION_PATCHES[id]);
    await expect(page.locator('[data-sc-stage]')).toHaveAttribute('data-station', id);

    const ticks = page.locator('[data-testid="landing-progress"] span');
    await expect(ticks).toHaveCount(6);
    const index = STATION_ORDER.indexOf(id);
    const activeTicks = await ticks.evaluateAll((spans) =>
      spans
        .map((span, i) => (span.getAttribute('data-active') === 'true' ? i : -1))
        .filter((i) => i >= 0),
    );
    expect(activeTicks).toEqual(Array.from({ length: index + 1 }, (_, i) => i));

    expect(await canvasColorCount(page)).toBeGreaterThan(1);
  }

  await scrollToStation(page, 'tap');
  await expect(page.getByTestId('landing-freq')).toHaveText('420 Hz');
  await expect(page.getByTestId('landing-drop')).toHaveText('-7 semitones');
  await expect(page.locator('[data-landing-tap-noise]')).toHaveText('0.55');
  await expect(page.locator('[data-landing-tap-decay]')).toHaveText('70 ms');

  await scrollToStation(page, 'switch');
  await expect(page.getByTestId('landing-freq')).toHaveText('520 Hz');
  await expect(page.getByTestId('landing-drop')).toHaveText('+7 semitones');
  await expect(page.getByTestId('landing-cutoff')).toHaveText('5200 Hz');
  await expect(page.getByTestId('landing-duration')).toHaveText('120 ms');
  await expect(page.locator('[data-landing-tap-noise]')).toHaveText('0.25');

  await scrollToStation(page, 'chime');
  await expect(page.getByTestId('landing-freq')).toHaveText('880 Hz');
  await expect(page.getByTestId('landing-drop')).toHaveText('+5 semitones');
  await expect(page.getByTestId('landing-cutoff')).toHaveText('9000 Hz');
  await expect(page.getByTestId('landing-noise')).toHaveText('Noise 0.10');
  await expect(page.getByTestId('landing-decay')).toHaveText('Decay 240 ms');
  await expect(page.getByTestId('landing-duration')).toHaveText('420 ms');

  await scrollToStation(page, 'thud');
  await expect(page.getByTestId('landing-freq')).toHaveText('150 Hz');
  await expect(page.getByTestId('landing-drop')).toHaveText('-14 semitones');
  await expect(page.getByTestId('landing-cutoff')).toHaveText('700 Hz');
  await expect(page.getByTestId('landing-noise')).toHaveText('Noise 0.55');
  await expect(page.getByTestId('landing-decay')).toHaveText('Decay 180 ms');
  await expect(page.getByTestId('landing-duration')).toHaveText('360 ms');

  await scrollToStation(page, 'export');
  await expect(page.getByTestId('landing-freq')).toHaveText('150 Hz');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Error Thud');

  expect(errors).toEqual([]);
});

test('trigger click and Space on the body play the active patch', async ({ page, baseURL }) => {
  const { errors } = collectIssues(page, baseURL);
  await installAudioContextCounter(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  expect(await audioContextCount(page)).toBe(0);

  await scrollToStation(page, 'arrival');
  await clickInPlace(page, page.getByTestId('landing-trigger'), 'landing-trigger');
  await expectPlaying(page);
  await expectReady(page);
  expect(await audioContextCount(page)).toBeGreaterThanOrEqual(1);

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.keyboard.press('Space');
  await expectPlaying(page);
  await expectReady(page);

  await scrollToStation(page, 'thud');
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.keyboard.press('Space');
  await expect.poll(() => statusText(page), { timeout: 3000 }).toMatch(/^Playing 3[0-9]{2} ms$/);
  await expectReady(page);

  expect(errors).toEqual([]);
});

test('switch station toggle flips state, plays, and survives scroll round trips', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await installAudioContextCounter(page);
  await page.goto('/', { waitUntil: 'networkidle' });

  await scrollToStation(page, 'switch');
  const toggle = page.getByTestId('landing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toContainText('Off');

  await clickInPlace(page, toggle, 'landing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toContainText('On');
  await expectPlaying(page);
  await expectReady(page);
  expect(await audioContextCount(page)).toBeGreaterThanOrEqual(1);

  await scrollToStation(page, 'thud');
  await scrollToStation(page, 'switch');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Toggle On');

  await clickInPlace(page, toggle, 'landing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toContainText('Off');

  expect(errors).toEqual([]);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`no horizontal overflow or clipped controls at ${viewport.width}x${viewport.height}`, async ({
    page,
    baseURL,
  }) => {
    const { errors } = collectIssues(page, baseURL);
    await page.setViewportSize(viewport);
    await page.goto('/', { waitUntil: 'networkidle' });

    const overflowAt = async (): Promise<number> =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    const checkInViewport = async (testId: string): Promise<void> => {
      const locator = page.getByTestId(testId);
      await expect(locator).toBeVisible();
      const box = await locator.boundingBox();
      expect(box, `${testId} has a bounding box`).not.toBeNull();
      if (!box) {
        return;
      }
      expect(box.x, `${testId} left`).toBeGreaterThanOrEqual(-2);
      expect(box.y, `${testId} top`).toBeGreaterThanOrEqual(-2);
      expect(box.x + box.width, `${testId} right`).toBeLessThanOrEqual(viewport.width + 2);
      expect(box.y + box.height, `${testId} bottom`).toBeLessThanOrEqual(viewport.height + 2);
    };

    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await overflowAt()).toBeLessThanOrEqual(1);
    await checkInViewport('landing-open-studio');
    await checkInViewport('landing-hero-play');

    for (const id of ['arrival', 'thud', 'export'] as const) {
      await scrollToStation(page, id);
      expect(await overflowAt()).toBeLessThanOrEqual(1);
      await checkInViewport('landing-trigger');
      await checkInViewport('landing-scope');
      await checkInViewport(`landing-station-${id}`);
      if (id === 'export') {
        await checkInViewport('landing-download-wav');
        await checkInViewport('landing-copy-snippet');
        await checkInViewport('landing-open-studio-final');
      }
    }

    expect(errors).toEqual([]);
  });
}

test('reduced motion loads, reaches every station, and keeps controls working', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('landing-status')).toHaveText('Ready');

  for (const id of STATION_ORDER) {
    await scrollToStation(page, id);
    await expect(page.getByTestId(`landing-station-${id}`)).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('landing-station-label')).toHaveText(STATION_LABELS[id]);
    await expect(page.getByTestId('landing-patch-name')).toHaveText(STATION_PATCHES[id]);
    expect(await canvasColorCount(page)).toBeGreaterThan(1);
    await expect(page.getByTestId('landing-status')).toHaveText('Ready');
  }

  await clickInPlace(page, page.getByTestId('landing-trigger'), 'landing-trigger');
  await expectPlaying(page);
  await expectReady(page);

  await scrollToStation(page, 'switch');
  const toggle = page.getByTestId('landing-toggle');
  await clickInPlace(page, toggle, 'landing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toContainText('On');
  await expectPlaying(page);
  await expectReady(page);

  expect(errors).toEqual([]);
});

async function scrollToProgress(page: Page, p: number): Promise<void> {
  await waitForActLayout(page);
  await page.evaluate((progress) => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    if (!act) {
      throw new Error('Missing landing act.');
    }
    const top = act.getBoundingClientRect().top + window.scrollY;
    const total = act.offsetHeight - window.innerHeight;
    window.scrollTo(0, top + total * progress);
  }, p);
}

test('export deck downloads a valid WAV and restores the button', async ({ page, baseURL }) => {
  const { errors } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });
  await scrollToStation(page, 'export');
  await expect(page.getByTestId('landing-station-export')).toBeVisible();

  const snippetText = ((await page.getByTestId('landing-snippet').textContent()) ?? '').trim();
  expect(snippetText).toContain('export function playTock(');
  const nonEmptyLines = snippetText.split('\n').filter((line) => line.trim().length > 0);
  expect(nonEmptyLines.length).toBeLessThanOrEqual(22);

  const downloadPromise = page.waitForEvent('download');
  await clickInPlace(page, page.getByTestId('landing-download-wav'), 'landing-download-wav');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^tock-error-thud-\d+ms\.wav$/);

  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const bytes = readFileSync(filePath ?? '');
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('ascii')).toBe('WAVE');

  await expect(page.getByTestId('landing-export-status')).toContainText('Downloaded');
  await expect(page.getByTestId('landing-download-wav')).toHaveText('Download .wav');
  await expect(page.getByTestId('landing-download-wav')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('copy TypeScript writes the real snippet and shows Copied then restores', async ({
  page,
  context,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/', { waitUntil: 'networkidle' });
  await scrollToStation(page, 'export');

  const snippetText = ((await page.getByTestId('landing-snippet').textContent()) ?? '').trim();
  const copyBtn = page.getByTestId('landing-copy-snippet');
  await clickInPlace(page, copyBtn, 'landing-copy-snippet');

  await expect(copyBtn).toHaveText('Copied');
  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText.trim()).toBe(snippetText);
  expect(clipboardText).toContain('export function playTock(');
  await expect(page.getByTestId('landing-export-status')).toHaveText('TypeScript snippet copied.');

  await expect(copyBtn).toHaveText('Copy TypeScript', { timeout: 3000 });
  expect(errors).toEqual([]);
});

test('final Open the studio link navigates to the studio', async ({ page, baseURL }) => {
  const { errors } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });
  await scrollToStation(page, 'export');

  await clickInPlace(
    page,
    page.getByTestId('landing-open-studio-final'),
    'landing-open-studio-final',
  );
  await expect(page).toHaveURL(/\/studio\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tock');
  await expect(page.getByTestId('status')).toHaveText('Ready');
  expect(errors).toEqual([]);
});

test('station thresholds switch at the exact boundaries', async ({ page, baseURL }) => {
  const { errors } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });

  const cases: Array<{ p: number; station: StationId }> = [
    { p: 0.079, station: 'arrival' },
    { p: 0.081, station: 'tap' },
    { p: 0.259, station: 'tap' },
    { p: 0.261, station: 'switch' },
    { p: 0.419, station: 'switch' },
    { p: 0.421, station: 'chime' },
    { p: 0.539, station: 'chime' },
    { p: 0.541, station: 'thud' },
    { p: 0.819, station: 'thud' },
    { p: 0.821, station: 'export' },
  ];

  for (const entry of cases) {
    await scrollToProgress(page, entry.p);
    await expect(page.getByTestId(`landing-station-${entry.station}`)).toHaveAttribute(
      'data-active',
      'true',
    );
    await expect(page.getByTestId('landing-patch-name')).toHaveText(STATION_PATCHES[entry.station]);
    await expect(page.locator('[data-sc-stage]')).toHaveAttribute('data-station', entry.station);
  }

  expect(errors).toEqual([]);
});

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 320, height: 700 },
]) {
  test(`stations fit without clipping at ${viewport.width}x${viewport.height}`, async ({
    page,
    baseURL,
  }) => {
    const { errors } = collectIssues(page, baseURL);
    await page.setViewportSize(viewport);
    await page.goto('/', { waitUntil: 'networkidle' });

    const checkInViewport = async (selector: string): Promise<void> => {
      const locator = page.locator(selector);
      await expect(locator).toBeVisible();
      const box = await locator.boundingBox();
      expect(box, `${selector} has a bounding box`).not.toBeNull();
      if (!box) {
        return;
      }
      expect(box.x, `${selector} left`).toBeGreaterThanOrEqual(-2);
      expect(box.y, `${selector} top`).toBeGreaterThanOrEqual(-2);
      expect(box.x + box.width, `${selector} right`).toBeLessThanOrEqual(viewport.width + 2);
      expect(box.y + box.height, `${selector} bottom`).toBeLessThanOrEqual(viewport.height + 2);
    };

    for (const id of ['arrival', 'tap', 'chime', 'thud', 'export'] as const) {
      await scrollToStation(page, id);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `overflow at ${id}`).toBeLessThanOrEqual(1);
      await checkInViewport('[data-testid="landing-scope"]');
      await checkInViewport('[data-testid="landing-trigger"]');
      await checkInViewport(`[data-testid="landing-station-${id}"]`);
      if (id === 'thud') {
        await checkInViewport('.landing-station-line');
      }
      if (id === 'export') {
        await checkInViewport('[data-testid="landing-download-wav"]');
        await checkInViewport('[data-testid="landing-copy-snippet"]');
        await checkInViewport('[data-testid="landing-snippet"]');
        await checkInViewport('[data-testid="landing-open-studio-final"]');
      }
    }

    expect(errors).toEqual([]);
  });
}

test('pointer light follows the pointer on fine pointer desktop only', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await scrollToStation(page, 'arrival');
  const stageBox = await page.locator('[data-sc-stage]').boundingBox();
  expect(stageBox).not.toBeNull();
  const stageCenterX = (stageBox?.x ?? 0) + (stageBox?.width ?? 0) / 2;
  const stageCenterY = (stageBox?.y ?? 0) + (stageBox?.height ?? 0) / 2;

  await page.mouse.move(stageCenterX - 120, stageCenterY - 60);
  await page.mouse.move(stageCenterX + 20, stageCenterY);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.querySelector<HTMLElement>('[data-sc-stage]') ?? document.body)
          .getPropertyValue('--light-x')
          .trim(),
      ),
    )
    .not.toBe('');

  const lightX = await page.evaluate(() =>
    getComputedStyle(document.querySelector<HTMLElement>('[data-sc-stage]') ?? document.body)
      .getPropertyValue('--light-x')
      .trim(),
  );
  const lightY = await page.evaluate(() =>
    getComputedStyle(document.querySelector<HTMLElement>('[data-sc-stage]') ?? document.body)
      .getPropertyValue('--light-y')
      .trim(),
  );
  expect(lightX).toMatch(/^\d+(\.\d+)?%$/);
  expect(lightY).toMatch(/^\d+(\.\d+)?%$/);
  expect(errors).toEqual([]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'networkidle' });
  await scrollToStation(page, 'arrival');
  await page.mouse.move(stageCenterX - 120, stageCenterY - 60);
  await page.mouse.move(stageCenterX + 20, stageCenterY);
  await page.waitForTimeout(150);
  const reducedLight = await page.evaluate(() => ({
    x: getComputedStyle(document.querySelector<HTMLElement>('[data-sc-stage]') ?? document.body)
      .getPropertyValue('--light-x')
      .trim(),
    y: getComputedStyle(document.querySelector<HTMLElement>('[data-sc-stage]') ?? document.body)
      .getPropertyValue('--light-y')
      .trim(),
  }));
  expect(reducedLight).toEqual({ x: '', y: '' });
});

test('Space on the focused toggle flips it once and plays without a global double fire', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });
  await scrollToStation(page, 'switch');

  const toggle = page.getByTestId('landing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.focus();
  await page.keyboard.press('Space');

  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toContainText('On');
  await expectPlaying(page);
  await expectReady(page);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});
