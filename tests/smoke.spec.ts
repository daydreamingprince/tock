import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const entries = [
  {
    path: '/',
    heading: /UI sounds/i,
    linkName: /open the studio/i,
    linkTestId: 'landing-open-studio',
    fontPrefix: './fonts/',
  },
  {
    path: '/studio/',
    heading: /Tock/i,
    linkName: /back/i,
    linkTestId: '',
    fontPrefix: '../fonts/',
  },
];

for (const entry of entries) {
  test(`${entry.path} loads with its heading, cross-link, and no errors`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    const externalRequests: string[] = [];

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
      const base = new URL(baseURL ?? 'http://127.0.0.1:4173');
      if (url.origin !== base.origin && url.protocol !== 'data:' && url.protocol !== 'blob:') {
        externalRequests.push(request.url());
      }
    });

    const response = await page.goto(entry.path, { waitUntil: 'networkidle' });
    expect(response?.ok()).toBe(true);

    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    await expect(heading).toContainText(entry.heading);

    if (entry.linkTestId) {
      await expect(page.getByTestId(entry.linkTestId)).toBeVisible();
    } else {
      await expect(page.getByRole('link', { name: entry.linkName })).toBeVisible();
    }

    const fontsLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        instrumentSans: document.fonts.check('16px "Instrument Sans"'),
        fragmentMono: document.fonts.check('16px "Fragment Mono"'),
        families: [...document.fonts].map((face) => `${face.family}:${face.status}`),
      };
    });
    expect(fontsLoaded.instrumentSans).toBe(true);
    expect(fontsLoaded.fragmentMono).toBe(true);
    expect(fontsLoaded.families.length).toBeGreaterThanOrEqual(2);

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('the landing and studio pages link to each other', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('landing-open-studio').click();
  await expect(page).toHaveURL(/\/studio\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.getByRole('link', { name: /back/i }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('production build emits both entries, fonts, and relative URLs', () => {
  const dist = join(process.cwd(), 'dist');
  expect(existsSync(join(dist, 'index.html')), 'Run npm run build before test:e2e').toBe(true);
  expect(existsSync(join(dist, 'studio', 'index.html'))).toBe(true);

  const fontFiles = readdirSync(join(dist, 'fonts')).sort();
  expect(fontFiles).toEqual(
    expect.arrayContaining([
      'instrument-sans-latin-variable.woff2',
      'fragment-mono-latin-400.woff2',
      'instrument-sans-OFL.txt',
      'fragment-mono-OFL.txt',
    ]),
  );
  expect(existsSync(join(dist, 'favicon.svg'))).toBe(true);
  expect(existsSync(join(dist, 'THIRD_PARTY_NOTICES.md'))).toBe(true);

  for (const entry of entries) {
    const relativePath = entry.path === '/' ? 'index.html' : 'studio/index.html';
    const html = readFileSync(join(dist, relativePath), 'utf8');

    expect(html).toMatch(/<script[^>]+type="module"[^>]+src="\.\.?\/assets\//);
    expect(html).not.toMatch(/(?:src|href)="\/(?!\/)/);
    expect(html).toContain(`${entry.fontPrefix}instrument-sans-latin-variable.woff2`);
    expect(html).toContain(`${entry.fontPrefix}fragment-mono-latin-400.woff2`);
    expect(html).toContain(`${entry.fontPrefix}`);
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  }

  const assetsDir = join(dist, 'assets');
  expect(existsSync(assetsDir)).toBe(true);
  const cssFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.css'));
  expect(cssFiles.length).toBeGreaterThan(0);

  const allCss = cssFiles.map((cssFile) => readFileSync(join(assetsDir, cssFile), 'utf8')).join('\n');
  for (const cssFile of cssFiles) {
    const css = readFileSync(join(assetsDir, cssFile), 'utf8');
    expect(css, cssFile).not.toMatch(/url\(\s*["']?https?:\/\//i);
    expect(css, cssFile).not.toMatch(/url\(\s*["']?\/(?!\/)/);
    expect(css, cssFile).not.toMatch(/transition\s*:\s*all/i);
    expect(css, cssFile).toContain('prefers-reduced-motion');
  }
  expect(allCss).toContain('@font-face');
  expect(allCss).toContain('fonts/');
  expect(allCss).toContain('.sr-only');
  expect(allCss).toContain('.mono');
});

test('design tokens match the spec and base utilities are live', async ({ page }) => {
  await page.goto('/');

  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const get = (name: string) => style.getPropertyValue(name).trim().toLowerCase();
    return {
      colors: {
        canvas: get('--color-canvas'),
        surface: get('--color-surface'),
        well: get('--color-well'),
        ink: get('--color-ink'),
        inkSoft: get('--color-ink-soft'),
        line: get('--color-line'),
        accent: get('--color-accent'),
        error: get('--color-error'),
      },
      fontUi: get('--font-ui'),
      fontMono: get('--font-mono'),
      easeOut: get('--ease-out'),
      spaces: Array.from({ length: 10 }, (_, index) => get(`--space-${index + 1}`)),
      maxRadius: get('--radius-5'),
    };
  });

  expect(tokens.colors).toEqual({
    canvas: '#edeae3',
    surface: '#f7f5f0',
    well: '#dfdcd4',
    ink: '#191b1a',
    inkSoft: '#5b5f59',
    line: '#c7c3b9',
    accent: '#e2442b',
    error: '#9e2f1f',
  });
  expect(tokens.fontUi).toContain('"instrument sans"');
  expect(tokens.fontMono).toContain('"fragment mono"');
  expect(tokens.easeOut).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  expect(tokens.spaces.every((value) => value.length > 0)).toBe(true);
  expect(tokens.maxRadius).toBe('8px');

  const utilities = await page.evaluate(() => {
    const mono = document.querySelector('.mono');
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = 'Screen reader only';
    document.body.append(sr);
    const monoStyle = mono ? getComputedStyle(mono) : null;
    const srStyle = getComputedStyle(sr);
    return {
      monoFamily: monoStyle?.fontFamily.toLowerCase() ?? '',
      srPosition: srStyle.position,
      srWidth: srStyle.width,
      srOverflow: srStyle.overflow,
      h1Balance: getComputedStyle(document.querySelector('h1') ?? document.body).textWrap,
    };
  });

  expect(utilities.monoFamily).toContain('fragment mono');
  expect(utilities.srPosition).toBe('absolute');
  expect(utilities.srWidth).toBe('1px');
  expect(utilities.srOverflow).toBe('hidden');
  expect(utilities.h1Balance).toBe('balance');
});
