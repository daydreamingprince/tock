import { test, expect, type Page } from '@playwright/test';

const FEATURE_TITLES = [
  'Undo every edit',
  'Test in real controls',
  'Copy real code',
  'Agent-ready prompt',
  'Tiny trimmed WAVs',
  'Share a patch by link',
  '16 sounds in two sets',
  'Runs in your browser',
];

function collectIssues(page: Page, baseURL: string | undefined) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const external: string[] = [];
  const baseOrigin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    } else if (message.type() === 'warning') {
      warnings.push(`console: ${message.text()}`);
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
  return { errors, warnings, external };
}

async function installAudioCounters(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as unknown as { __ctxCount?: number; __oscStarts?: number };
    holder.__ctxCount = 0;
    holder.__oscStarts = 0;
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
    const originalStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function patchedStart(
      this: OscillatorNode,
      ...args: Parameters<OscillatorNode['start']>
    ) {
      try {
        if (!(this.context instanceof OfflineAudioContext)) {
          holder.__oscStarts = (holder.__oscStarts ?? 0) + 1;
        }
      } catch {
        // Counting is best effort.
      }
      return originalStart.apply(this, args);
    };
  });
}

async function audioCounters(page: Page): Promise<{ ctx: number; osc: number }> {
  return page.evaluate(() => {
    const holder = window as unknown as { __ctxCount?: number; __oscStarts?: number };
    return { ctx: holder.__ctxCount ?? 0, osc: holder.__oscStarts ?? 0 };
  });
}

async function waitForActLayout(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    return Boolean(act && act.offsetHeight > window.innerHeight * 2);
  });
}

async function scrollToStation(page: Page, id: string, frac = 0.5): Promise<void> {
  await waitForActLayout(page);
  const ranges: Record<string, [number, number]> = {
    arrival: [0, 0.08],
    tap: [0.08, 0.26],
    switch: [0.26, 0.42],
    chime: [0.42, 0.54],
    thud: [0.54, 0.82],
    export: [0.82, 1],
  };
  const range = ranges[id] ?? [0, 1];
  const p = range[0] + (range[1] - range[0]) * frac;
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

test('landing shell structure, copy, links, and footer', async ({ page, baseURL }) => {
  const { errors, external } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });

  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveCount(1);
  await expect(h1).toContainText('UI sounds');
  await expect(h1).toContainText('shaped on the bench');
  await expect(page.locator('.lp-mark')).toHaveText('shaped');

  const header = page.locator('.lp-header');
  const headerNav = header.locator('.lp-nav');
  await expect(headerNav.getByRole('link', { name: 'Features' })).toHaveAttribute(
    'href',
    '#features',
  );
  await expect(headerNav.getByRole('link', { name: 'Studio', exact: true })).toHaveAttribute(
    'href',
    './studio/',
  );
  const headerGithub = headerNav.getByRole('link', { name: 'GitHub' });
  await expect(headerGithub).toHaveAttribute('href', 'https://github.com/daydreamingprince/tock');
  await expect(headerGithub).toHaveAttribute('rel', /noopener/);

  const openStudio = page.getByTestId('landing-open-studio');
  await expect(openStudio).toBeVisible();
  await expect(openStudio).toHaveAttribute('data-open-studio', '');
  await expect(openStudio).toHaveAttribute('href', './studio/');
  await expect(page.getByTestId('landing-hero-play')).toBeVisible();

  const meta = page.locator('.lp-hero .lp-hero-meta');
  await expect(meta).toContainText('Zero audio files');
  await expect(meta).toContainText('Zero runtime dependencies');
  await expect(meta).toContainText('MIT');

  const features = page.locator('#features .lp-feature');
  await expect(features).toHaveCount(8);
  expect(await features.locator('.lp-feature-title').allTextContents()).toEqual(FEATURE_TITLES);
  await expect(page.locator('#features .lp-feature-icon svg')).toHaveCount(8);

  const close = page.locator('.lp-close');
  await expect(close.getByRole('heading', { level: 2 })).toHaveText(
    'Make the next click sound like yours.',
  );
  const closeStudio = page.getByTestId('landing-close-studio');
  await expect(closeStudio).toHaveAttribute('data-open-studio', '');
  await expect(closeStudio).toHaveAttribute('href', './studio/');
  const closeGithub = close.getByRole('link', { name: /Star on GitHub/i });
  await expect(closeGithub).toHaveAttribute('href', 'https://github.com/daydreamingprince/tock');
  await expect(closeGithub).toHaveAttribute('rel', /noopener/);

  const footerLinks = page.locator('.lp-footer-links a');
  await expect(footerLinks).toHaveCount(4);
  await expect(footerLinks.filter({ hasText: 'License' })).toHaveAttribute(
    'href',
    'https://github.com/daydreamingprince/tock/blob/main/LICENSE',
  );
  await expect(footerLinks.filter({ hasText: 'Notices' })).toHaveAttribute(
    'href',
    'https://github.com/daydreamingprince/tock/blob/main/public/THIRD_PARTY_NOTICES.md',
  );
  const footerMark = page.locator('.lp-footer-mark');
  await expect(footerMark).toHaveText('Tock');
  await expect(footerMark).toHaveAttribute('aria-hidden', 'true');

  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('hero play prewarms on pointerdown, plays Soft Tap without changing station, and reuses one context', async ({
  page,
}) => {
  await installAudioCounters(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  expect(await audioCounters(page)).toEqual({ ctx: 0, osc: 0 });

  const heroPlay = page.getByTestId('landing-hero-play');
  await heroPlay.dispatchEvent('pointerdown');
  await page.waitForTimeout(150);
  const afterPrewarm = await audioCounters(page);
  expect(afterPrewarm.ctx).toBe(1);
  expect(afterPrewarm.osc).toBe(0);
  await expect(page.getByTestId('landing-status')).toHaveText('Ready');

  await heroPlay.click();
  await expectPlaying(page);
  expect((await audioCounters(page)).osc).toBeGreaterThanOrEqual(1);
  await expectReady(page);
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Soft Tap');
  await expect(page.getByTestId('landing-station-arrival')).toHaveAttribute('data-active', 'true');

  await heroPlay.click();
  await expectPlaying(page);
  await expectReady(page);
  expect((await audioCounters(page)).ctx).toBe(1);
});

test('metadata, speculation rules, data-open-studio, and robots.txt', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });

  await expect(page).toHaveTitle('Tock: UI micro-sound studio');
  const description = await page.locator('meta[name="description"]').getAttribute('content');
  expect(description ?? '').not.toHaveLength(0);
  expect(description ?? '').not.toContain('\u2014');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#EDEAE3');

  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Tock: UI micro-sound studio',
  );
  const ogDescription = await page
    .locator('meta[property="og:description"]')
    .getAttribute('content');
  expect(ogDescription ?? '').not.toHaveLength(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    'content',
    'https://daydreamingprince.github.io/tock/',
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /\/social-preview\.png$/,
  );
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
    'content',
    /\/social-preview\.png$/,
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );

  const rulesText = await page.locator('script[type="speculationrules"]').textContent();
  const rules = JSON.parse(rulesText ?? '{}') as {
    prefetch?: Array<{ where?: { selector_matches?: string }; eagerness?: string }>;
  };
  expect(rules.prefetch?.[0]?.eagerness).toBe('moderate');
  expect(rules.prefetch?.[0]?.where?.selector_matches ?? '').toContain('a[data-open-studio]');

  for (const testId of ['landing-open-studio', 'landing-close-studio'] as const) {
    const link = page.getByTestId(testId);
    await expect(link).toHaveAttribute('data-open-studio', '');
    await expect(link).toHaveAttribute('href', './studio/');
  }

  const robots = await page.request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const robotsBody = await robots.text();
  expect(robotsBody).toContain('User-agent: *');
  expect(robotsBody).toContain('Allow: /');
});

test('landing stays usable before lazy ScrollCraft resolves and mounts without warnings', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const { errors, warnings } = collectIssues(page, baseURL);
  let requestCount = 0;

  await page.route('**/src/landing/vendor/scrollcraft.js*', async (route) => {
    requestCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(
    await page.evaluate(() => Boolean((window as unknown as { ScrollCraft?: unknown }).ScrollCraft)),
  ).toBe(false);

  await page.getByTestId('landing-hero-play').click();
  await expectPlaying(page);
  await scrollToStation(page, 'switch');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Toggle On');
  await expect(page.getByTestId('landing-station-label')).toHaveText('Switch');
  expect(await canvasColorCount(page)).toBeGreaterThan(1);

  await page.waitForFunction(
    () => {
      const api = (window as unknown as { ScrollCraft?: { instances?: unknown[] } }).ScrollCraft;
      return Boolean(api && Array.isArray(api.instances) && api.instances.length > 0);
    },
    undefined,
    { timeout: 8000 },
  );
  expect(requestCount).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
  expect(warnings).toEqual([]);

  await page.unroute('**/src/landing/vendor/scrollcraft.js*');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => {
      const api = (window as unknown as { ScrollCraft?: { instances?: unknown[] } }).ScrollCraft;
      return Boolean(api && Array.isArray(api.instances) && api.instances.length > 0);
    },
    undefined,
    { timeout: 8000 },
  );
  await scrollToStation(page, 'tap');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Soft Tap');
  expect(errors).toEqual([]);
  expect(warnings).toEqual([]);
});

test('Space preference off disables the shortcut, updates the hint, and keeps hero play working', async ({
  page,
}) => {
  await installAudioCounters(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem(
        'tock.prefs.v1',
        JSON.stringify({ previewVolume: 1, previewMuted: false, spacePlays: false }),
      );
    } catch {
      // Storage may be unavailable in some contexts.
    }
  });
  await page.goto('/', { waitUntil: 'networkidle' });

  await expect(page.locator('.landing-hint')).toHaveText(
    'Space shortcut is off. Use Play to hear the patch.',
  );
  expect((await audioCounters(page)).ctx).toBe(0);

  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  await expect(page.getByTestId('landing-status')).toHaveText('Ready');
  expect((await audioCounters(page)).ctx).toBe(0);

  await page.getByTestId('landing-hero-play').click();
  await expectPlaying(page);
  await expectReady(page);
  expect((await audioCounters(page)).ctx).toBeGreaterThanOrEqual(1);
});

test('default Space preference keeps the hint and plays the active patch', async ({ page }) => {
  await installAudioCounters(page);
  await page.goto('/', { waitUntil: 'networkidle' });

  await expect(page.locator('.landing-hint')).toHaveText(
    'Not a video. This is the real bench. Scroll to retune, press Space to play.',
  );
  expect((await audioCounters(page)).ctx).toBe(0);

  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
  await page.keyboard.press('Space');
  await expectPlaying(page);
  await expectReady(page);
  expect((await audioCounters(page)).ctx).toBeGreaterThanOrEqual(1);
});

test('landing shell fits without horizontal overflow across viewports', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const { errors } = collectIssues(page, baseURL);
  const viewports = [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 700 },
    { width: 720, height: 450 },
  ];

  const assertInViewport = async (
    locator: ReturnType<Page['locator']>,
    viewport: { width: number; height: number },
    label: string,
  ): Promise<void> => {
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${label} box`).not.toBeNull();
    if (!box) {
      return;
    }
    expect(box.x, `${label} left`).toBeGreaterThanOrEqual(-2);
    expect(box.y, `${label} top`).toBeGreaterThanOrEqual(-2);
    expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(viewport.width + 2);
    expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(viewport.height + 2);
  };

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/', { waitUntil: 'networkidle' });
    const overflow = async (): Promise<number> =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );

    expect(await overflow(), `top overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);

    const h1 = page.getByRole('heading', { level: 1 });
    const h1Box = await h1.boundingBox();
    expect(h1Box, 'h1 box').not.toBeNull();
    if (h1Box) {
      expect(h1Box.x).toBeGreaterThanOrEqual(-2);
      expect(h1Box.x + h1Box.width).toBeLessThanOrEqual(viewport.width + 2);
    }
    const markBox = await page.locator('.lp-mark').boundingBox();
    expect(markBox, 'mark box').not.toBeNull();
    if (markBox) {
      expect(markBox.x).toBeGreaterThanOrEqual(-2);
      expect(markBox.x + markBox.width).toBeLessThanOrEqual(viewport.width + 2);
    }

    await assertInViewport(
      page.getByTestId('landing-open-studio'),
      viewport,
      'hero open studio',
    );
    await assertInViewport(page.getByTestId('landing-hero-play'), viewport, 'hero play');

    await page.locator('#features').scrollIntoViewIfNeeded();
    expect(await overflow(), `features overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    const featureChecks = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const problems: string[] = [];
      document.querySelectorAll<HTMLElement>('.lp-feature-title, .lp-feature-copy').forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && (rect.left < -2 || rect.right > width + 2)) {
          problems.push(`${el.className}: ${rect.left}-${rect.right}`);
        }
      });
      return problems;
    });
    expect(featureChecks, `feature text overflow at ${viewport.width}x${viewport.height}`).toEqual([]);

    const footerMarkWidth = await page.evaluate(() => {
      const mark = document.querySelector<HTMLElement>('.lp-footer-mark');
      if (!mark) {
        return 0;
      }
      return mark.getBoundingClientRect().width;
    });
    expect(footerMarkWidth).toBeGreaterThan(0);
    expect(await overflow(), `footer overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);

    await assertInViewport(
      page.getByTestId('landing-close-studio'),
      viewport,
      'close studio',
    );
    await assertInViewport(
      page.locator('.lp-close a[href="https://github.com/daydreamingprince/tock"]'),
      viewport,
      'close github',
    );
    expect(await overflow(), `close overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
  }

  expect(errors).toEqual([]);
});
