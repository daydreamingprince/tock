import { test, expect, type Page } from '@playwright/test';

test.setTimeout(90_000);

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

async function statusText(page: Page): Promise<string> {
  return ((await page.getByTestId('landing-status').textContent()) ?? '').trim();
}

test('landing shell, hero play, and thud station work across browsers', async ({
  page,
  baseURL,
}) => {
  const { errors, external } = collectIssues(page, baseURL);
  await page.goto('/', { waitUntil: 'networkidle' });

  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveCount(1);
  await expect(h1).toContainText('UI sounds');

  const heroPlay = page.getByTestId('landing-hero-play');
  await heroPlay.click();
  await expect.poll(() => statusText(page), { timeout: 4000 }).toMatch(/^Playing \d+ ms$/);
  await expect.poll(() => statusText(page), { timeout: 4000 }).toBe('Ready');

  await page.waitForFunction(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    return Boolean(act && act.offsetHeight > window.innerHeight * 2);
  });
  await page.evaluate(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    if (!act) {
      throw new Error('Missing landing act.');
    }
    const top = act.getBoundingClientRect().top + window.scrollY;
    const total = act.offsetHeight - window.innerHeight;
    window.scrollTo(0, top + total * 0.68);
  });
  await expect(page.getByTestId('landing-station-thud')).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('landing-patch-name')).toHaveText('Error Thud');

  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('studio hash throttling, undo/redo, export preview, and shortcuts work across browsers', async ({
  page,
  baseURL,
}) => {
  const { errors } = collectIssues(page, baseURL);
  await page.addInitScript(() => {
    const holder = window as unknown as { __replaceCount: number };
    holder.__replaceCount = 0;
    const original = History.prototype.replaceState;
    History.prototype.replaceState = function (
      this: History,
      ...args: Parameters<History['replaceState']>
    ): void {
      holder.__replaceCount += 1;
      return original.apply(this, args);
    };
  });
  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const freq = page.getByTestId('control-freq');
  await expect(freq).toHaveValue('420');

  const finalValue = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    let last = input.value;
    for (let i = 0; i < 180; i += 1) {
      last = String(200 + ((i * 13) % 2400));
      input.value = last;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return last;
  });
  await page.waitForTimeout(350);
  const replaceCount = await page.evaluate(
    () => (window as unknown as { __replaceCount: number }).__replaceCount,
  );
  expect(replaceCount).toBeGreaterThanOrEqual(1);
  expect(replaceCount).toBeLessThanOrEqual(10);

  const hashCheck = await page.evaluate(async () => {
    const patchModulePath = '/src/audio/patch.ts';
    const mod = (await import(/* @vite-ignore */ patchModulePath)) as {
      patchFromHash: (hash: string) => { pitch: { freq: number } } | null;
    };
    return {
      hash: location.hash,
      value: Number(
        (document.querySelector('[data-testid="control-freq"]') as HTMLInputElement).value,
      ),
      patchFreq: mod.patchFromHash(location.hash)?.pitch.freq ?? null,
    };
  });
  expect(hashCheck.value).toBe(Number(finalValue));
  expect(hashCheck.patchFreq).toBe(Number(finalValue));

  await page.getByTestId('preset-mechanical-click').click();
  await expect(freq).toHaveValue('1800');
  const undo = page.getByTestId('undo');
  const redo = page.getByTestId('redo');
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="control-freq"]') as HTMLInputElement;
    input.value = '900';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(freq).toHaveValue('900');
  await undo.click();
  await expect(freq).toHaveValue('1800');
  await redo.click();
  await expect(freq).toHaveValue('900');

  await page.getByTestId('export-format-agent').click();
  const preview = page.getByTestId('snippet-preview');
  await expect(preview).toContainText('export function bindTock(');
  await expect(preview).toContainText('not every click');

  await page.getByTestId('shortcuts-button').click();
  const dialog = page.getByTestId('shortcuts-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('shortcuts-close').click();
  await expect(dialog).toBeHidden();

  expect(errors).toEqual([]);
});
