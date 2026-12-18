import { test, expect, type Download, type Page } from '@playwright/test';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { extname, join, resolve, sep } from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

async function startStaticServer(
  root: string,
  prefix: string,
): Promise<{ origin: string; close: () => Promise<void> }> {
  const resolvedRoot = resolve(root);
  const server = createServer((request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);
      if (!pathname.startsWith(prefix)) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      let relative = pathname.slice(prefix.length);
      if (relative === '' || relative.endsWith('/')) {
        relative = `${relative}index.html`;
      }
      const filePath = resolve(resolvedRoot, relative);
      if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${sep}`)) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      if (!existsSync(filePath) || !statSync(filePath).isFile()) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      const type = CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      createReadStream(filePath).pipe(response);
    } catch {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Server error');
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    throw new Error('Could not determine test server address.');
  }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => {
          if (error) {
            rejectClose(error);
          } else {
            resolveClose();
          }
        });
      }),
  };
}

function attachIssueCollectors(page: Page, origin: string): { errors: string[]; external: string[] } {
  const errors: string[] = [];
  const external: string[] = [];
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
    if (url.origin !== origin && url.protocol !== 'data:' && url.protocol !== 'blob:') {
      external.push(request.url());
    }
  });
  return { errors, external };
}

async function readDownload(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  if (!stream) {
    throw new Error('Download did not expose a readable stream.');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

interface WavSummary {
  riff: string;
  wave: string;
  format: number;
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bits: number;
  dataLength: number;
  nonzeroBytes: number;
  durationMs: number;
}

function parseWav(bytes: Buffer): WavSummary {
  expect(bytes.length).toBeGreaterThanOrEqual(44);
  const riff = bytes.subarray(0, 4).toString('ascii');
  const wave = bytes.subarray(8, 12).toString('ascii');
  expect(riff).toBe('RIFF');
  expect(wave).toBe('WAVE');

  let offset = 12;
  let format: number | null = null;
  let channels: number | null = null;
  let sampleRate: number | null = null;
  let byteRate: number | null = null;
  let blockAlign: number | null = null;
  let bits: number | null = null;
  let data: Buffer | null = null;

  while (offset + 8 <= bytes.length) {
    const id = bytes.subarray(offset, offset + 4).toString('ascii');
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    expect(end, `${id} chunk stays inside the file`).toBeLessThanOrEqual(bytes.length);
    if (id === 'fmt ') {
      expect(size).toBeGreaterThanOrEqual(16);
      format = bytes.readUInt16LE(start);
      channels = bytes.readUInt16LE(start + 2);
      sampleRate = bytes.readUInt32LE(start + 4);
      byteRate = bytes.readUInt32LE(start + 8);
      blockAlign = bytes.readUInt16LE(start + 12);
      bits = bytes.readUInt16LE(start + 14);
    } else if (id === 'data') {
      data = bytes.subarray(start, end);
    }
    offset = end + (size % 2);
  }

  expect(format, 'fmt chunk exists').not.toBeNull();
  expect(data, 'data chunk exists').not.toBeNull();
  const dataBytes = data ?? Buffer.alloc(0);
  let nonzeroBytes = 0;
  for (const byte of dataBytes) {
    if (byte !== 0) {
      nonzeroBytes += 1;
    }
  }

  return {
    riff,
    wave,
    format: format ?? 0,
    channels: channels ?? 0,
    sampleRate: sampleRate ?? 0,
    byteRate: byteRate ?? 0,
    blockAlign: blockAlign ?? 0,
    bits: bits ?? 0,
    dataLength: dataBytes.length,
    nonzeroBytes,
    durationMs: (dataBytes.length / (sampleRate ?? 44100) / (channels ?? 1) / ((bits ?? 16) / 8)) * 1000,
  };
}

test('production build works from a /tock/ subpath', async ({ browser }) => {
  const dist = join(process.cwd(), 'dist');
  expect(existsSync(join(dist, 'index.html')), 'Run npm run build before this test').toBe(true);
  expect(existsSync(join(dist, 'studio', 'index.html'))).toBe(true);
  expect(existsSync(join(dist, 'robots.txt'))).toBe(true);

  const server = await startStaticServer(dist, '/tock/');
  const context = await browser.newContext();
  const page = await context.newPage();
  const { errors, external } = attachIssueCollectors(page, server.origin);

  try {
    const landing = await page.goto(`${server.origin}/tock/`, { waitUntil: 'networkidle' });
    expect(landing?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle('Tock: UI micro-sound studio');
    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage ?? '').toMatch(/\/social-preview\.png$/);
    const speculationText = await page.locator('script[type="speculationrules"]').textContent();
    const speculationRules = JSON.parse(speculationText ?? '{}') as {
      prefetch?: Array<{ where?: { selector_matches?: string }; eagerness?: string }>;
    };
    expect(speculationRules.prefetch?.[0]?.eagerness).toBe('moderate');
    expect(speculationRules.prefetch?.[0]?.where?.selector_matches ?? '').toContain(
      'a[data-open-studio]',
    );

    const robots = await page.request.get(`${server.origin}/tock/robots.txt`);
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Allow: /');

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        instrumentSans: document.fonts.check('16px "Instrument Sans"'),
        fragmentMono: document.fonts.check('16px "Fragment Mono"'),
        loaded: [...document.fonts]
          .filter((face) => face.status === 'loaded')
          .map((face) => face.family.replace(/["']/g, '')),
      };
    });
    expect(fonts.instrumentSans).toBe(true);
    expect(fonts.fragmentMono).toBe(true);
    expect(fonts.loaded).toEqual(expect.arrayContaining(['Instrument Sans', 'Fragment Mono']));

    const landingStatus = page.getByTestId('landing-status');
    await expect(landingStatus).toHaveText('Ready');
    await page.getByTestId('landing-trigger').click();
    await expect(landingStatus).toHaveText(/^Playing \d+ ms$/);
    await expect(landingStatus).toHaveText('Ready', { timeout: 3000 });

    await page.getByTestId('landing-open-studio').click();
    await expect(page).toHaveURL(new RegExp(`${server.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/tock/studio/$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const studio = await page.goto(`${server.origin}/tock/studio/`, { waitUntil: 'networkidle' });
    expect(studio?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('patch-name')).toHaveText('Soft Tap');
    const studioStatus = page.getByTestId('status');
    await expect(studioStatus).toHaveText('Ready');
    await page.getByTestId('play-trigger').click();
    await expect(studioStatus).toHaveText(/^Playing \d+ ms$/);
    await expect(studioStatus).toHaveText('Ready', { timeout: 3000 });

    await expect(page.locator('#starter-presets .preset-btn')).toHaveCount(16);
    await expect(page.locator('[data-testid="export-format-tabs"] [role="tab"]')).toHaveCount(5);
    const preview = page.getByTestId('snippet-preview');
    const copySnippet = page.getByTestId('copy-snippet');
    await page.getByTestId('export-format-agent').click();
    await expect(preview).toContainText('export function bindTock(');
    await expect(preview).toContainText('not every click');
    await expect(copySnippet).toHaveText('Copy prompt');
    await page.getByTestId('export-format-json').click();
    expect(JSON.parse(((await preview.textContent()) ?? '').trim()).name).toBe('Soft Tap');
    await page.getByTestId('export-format-function').click();
    await expect(preview).toContainText('export function playTock(');

    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});

test('WAV downloads from landing and studio have valid PCM headers', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    if (!act) {
      throw new Error('Missing landing act.');
    }
    const top = act.getBoundingClientRect().top + window.scrollY;
    const total = act.offsetHeight - window.innerHeight;
    window.scrollTo(0, top + total * 0.91);
  });
  await expect(page.getByTestId('landing-station-export')).toHaveAttribute('data-active', 'true');

  const landingDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('landing-download-wav').click();
  const landingDownload = await landingDownloadPromise;
  expect(landingDownload.suggestedFilename()).toMatch(/^tock-.+-\d+ms\.wav$/);
  const landingWav = parseWav(await readDownload(landingDownload));

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const studioDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-wav').click();
  const studioDownload = await studioDownloadPromise;
  expect(studioDownload.suggestedFilename()).toMatch(/^tock-.+-\d+ms\.wav$/);
  const studioWav = parseWav(await readDownload(studioDownload));

  for (const wav of [landingWav, studioWav]) {
    expect(wav.riff).toBe('RIFF');
    expect(wav.wave).toBe('WAVE');
    expect(wav.format).toBe(1);
    expect(wav.channels).toBe(1);
    expect(wav.sampleRate).toBe(44100);
    expect(wav.bits).toBe(16);
    expect(wav.byteRate).toBe(88200);
    expect(wav.blockAlign).toBe(2);
    expect(wav.dataLength).toBeGreaterThan(0);
    expect(wav.dataLength % wav.blockAlign).toBe(0);
    expect(wav.durationMs).toBeGreaterThanOrEqual(10);
    expect(wav.durationMs).toBeLessThanOrEqual(650);
    expect(wav.nonzeroBytes).toBeGreaterThan(0);
  }
});

async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.fonts.check('16px "Instrument Sans"');
    document.fonts.check('16px "Fragment Mono"');
  });
}

async function scrollLandingTo(page: Page, progress: number): Promise<void> {
  await page.waitForFunction(() => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    return Boolean(act && act.offsetHeight > window.innerHeight * 2);
  });
  await page.evaluate((p) => {
    const act = document.querySelector<HTMLElement>('[data-testid="landing-act"]');
    if (!act) {
      throw new Error('Missing landing act.');
    }
    const top = act.getBoundingClientRect().top + window.scrollY;
    const total = act.offsetHeight - window.innerHeight;
    window.scrollTo(0, top + total * p);
  }, progress);
}

async function landingOverflow(page: Page): Promise<{ doc: number; body: number }> {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
}

async function landingCanvasColorCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="landing-scope"]');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) {
      return 0;
    }
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 16) {
      colors.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
    }
    return colors.size;
  });
}

async function boxInsideViewport(
  page: Page,
  testId: string,
  viewport: { width: number; height: number },
  tolerance = 2,
): Promise<void> {
  const locator = page.getByTestId(testId);
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${testId} has a bounding box`).not.toBeNull();
  if (!box) {
    return;
  }
  expect(box.x, `${testId} left`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.y, `${testId} top`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.x + box.width, `${testId} right`).toBeLessThanOrEqual(viewport.width + tolerance);
  expect(box.y + box.height, `${testId} bottom`).toBeLessThanOrEqual(viewport.height + tolerance);
}

test('four-viewport matrix keeps both pages overflow-free with key controls visible', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
  const viewports = [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 700 },
  ];

  for (const viewport of viewports) {
    const { errors } = attachIssueCollectors(page, origin);
    await page.setViewportSize(viewport);

    await page.goto('/', { waitUntil: 'networkidle' });
    await waitForFonts(page);
    let overflow = await landingOverflow(page);
    expect(overflow.doc, `landing document overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    expect(overflow.body, `landing body overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('landing-trigger')).toBeVisible();
    await expect(page.getByTestId('landing-open-studio')).toBeVisible();
    await expect(page.getByTestId('landing-station-arrival')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('landing-station-arrival')).toBeVisible();
    expect(await landingCanvasColorCount(page)).toBeGreaterThan(1);

    await scrollLandingTo(page, 0.91);
    await expect(page.getByTestId('landing-station-export')).toHaveAttribute('data-active', 'true');
    overflow = await landingOverflow(page);
    expect(overflow.doc, `landing export overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    expect(overflow.body, `landing export body overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('landing-open-studio-final')).toBeVisible();
    const exportBox = await page.getByTestId('landing-open-studio-final').boundingBox();
    expect(exportBox, 'landing final CTA box').not.toBeNull();
    if (exportBox) {
      expect(exportBox.x).toBeGreaterThanOrEqual(-2);
      expect(exportBox.y).toBeGreaterThanOrEqual(-2);
      expect(exportBox.x + exportBox.width).toBeLessThanOrEqual(viewport.width + 2);
      expect(exportBox.y + exportBox.height).toBeLessThanOrEqual(viewport.height + 2);
    }

    await page.goto('/studio/', { waitUntil: 'networkidle' });
    await waitForFonts(page);
    overflow = await landingOverflow(page);
    expect(overflow.doc, `studio document overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    expect(overflow.body, `studio body overflow at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('play-trigger')).toBeVisible();
    await expect(page.getByTestId('preset-soft-tap')).toBeVisible();
    await expect(page.getByTestId('control-freq')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Test in context' })).toBeVisible();
    await expect(page.getByTestId('download-wav')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Export' })).toBeVisible();

    expect(errors, `no console/page errors at ${viewport.width}x${viewport.height}`).toEqual([]);
    page.removeAllListeners('console');
    page.removeAllListeners('pageerror');
    page.removeAllListeners('request');
  }
});

test('200% zoom equivalent at 720x450 keeps controls reachable without horizontal overflow', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
  const { errors } = attachIssueCollectors(page, origin);
  const viewport = { width: 720, height: 450 };
  await page.setViewportSize(viewport);

  await page.goto('/', { waitUntil: 'networkidle' });
  await waitForFonts(page);
  let overflow = await landingOverflow(page);
  expect(overflow.doc, 'landing 200% document overflow').toBeLessThanOrEqual(1);
  expect(overflow.body, 'landing 200% body overflow').toBeLessThanOrEqual(1);
  await scrollLandingTo(page, 0);
  await expect(page.getByTestId('landing-station-arrival')).toHaveAttribute('data-active', 'true');
  await boxInsideViewport(page, 'landing-trigger', viewport);
  await boxInsideViewport(page, 'landing-station-arrival', viewport);
  await expect(page.getByTestId('landing-station-arrival')).toHaveAttribute('data-active', 'true');

  await scrollLandingTo(page, 0.91);
  await expect(page.getByTestId('landing-station-export')).toHaveAttribute('data-active', 'true');
  overflow = await landingOverflow(page);
  expect(overflow.doc, 'landing 200% export overflow').toBeLessThanOrEqual(1);
  expect(overflow.body, 'landing 200% export body overflow').toBeLessThanOrEqual(1);
  for (const testId of ['landing-download-wav', 'landing-copy-snippet', 'landing-open-studio-final'] as const) {
    const locator = page.getByTestId(testId);
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${testId} box`).not.toBeNull();
    if (box) {
      expect(box.x, `${testId} 200% left`).toBeGreaterThanOrEqual(-2);
      expect(box.x + box.width, `${testId} 200% right`).toBeLessThanOrEqual(viewport.width + 2);
      expect(box.y, `${testId} 200% top`).toBeGreaterThanOrEqual(-2);
      expect(box.y + box.height, `${testId} 200% bottom`).toBeLessThanOrEqual(viewport.height + 2);
    }
  }

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await waitForFonts(page);
  overflow = await landingOverflow(page);
  expect(overflow.doc, 'studio 200% document overflow').toBeLessThanOrEqual(1);
  expect(overflow.body, 'studio 200% body overflow').toBeLessThanOrEqual(1);
  for (const testId of ['play-trigger', 'preset-soft-tap', 'control-freq', 'download-wav'] as const) {
    const locator = page.getByTestId(testId);
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${testId} box`).not.toBeNull();
    if (box) {
      expect(box.x, `${testId} 200% left`).toBeGreaterThanOrEqual(-2);
      expect(box.x + box.width, `${testId} 200% right`).toBeLessThanOrEqual(viewport.width + 2);
      expect(box.y, `${testId} 200% top`).toBeGreaterThanOrEqual(-2);
      expect(box.y + box.height, `${testId} 200% bottom`).toBeLessThanOrEqual(viewport.height + 2);
    }
  }

  expect(errors).toEqual([]);
});

async function setRange(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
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

test('share flow round-trips a patch without autoplay and updates hash without history growth', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/studio/', { waitUntil: 'networkidle' });

  await page.getByTestId('preset-success-chime').click();
  await expect(page.getByTestId('patch-name')).toHaveText('Success Chime');
  await setRange(page, 'control-freq', '932');
  await expect(page.locator('#freq-value')).toHaveText('932 Hz');
  await expect(page).toHaveURL(/#patch=/);

  await page.getByTestId('copy-link').click();
  await expect(page.getByTestId('status')).toHaveText('Link copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(page.url());
  expect(copied).toContain('#patch=');

  const fresh = await context.newPage();
  await installAudioContextCounter(fresh);
  await fresh.goto(copied, { waitUntil: 'networkidle' });
  await expect(fresh.getByTestId('patch-name')).toHaveText('Success Chime');
  await expect(fresh.getByTestId('control-freq')).toHaveValue('932');
  await expect(fresh.locator('#freq-value')).toHaveText('932 Hz');
  await expect(fresh.getByTestId('status')).toContainText('Shared patch loaded');
  expect(await audioContextCount(fresh)).toBe(0);
  await expect(fresh.getByTestId('status')).not.toContainText('Playing');
  await fresh.waitForTimeout(250);
  expect(await audioContextCount(fresh)).toBe(0);
  await expect(fresh.getByTestId('status')).not.toContainText('Playing');

  await fresh.getByTestId('play-trigger').click();
  await expect(fresh.getByTestId('status')).toHaveText(/^Playing \d+ ms$/);
  expect(await audioContextCount(fresh)).toBeGreaterThanOrEqual(1);
  await fresh.close();

  const historyBefore = await page.evaluate(() => history.length);
  const hashBefore = await page.evaluate(() => location.hash);
  await setRange(page, 'control-freq', '1000');
  await expect(page.locator('#freq-value')).toHaveText('1000 Hz');
  await expect
    .poll(async () => page.evaluate(() => location.hash), { timeout: 3000 })
    .not.toBe(hashBefore);
  const hashAfter = await page.evaluate(() => location.hash);
  expect(hashAfter).toMatch(/^#patch=/);
  expect(await page.evaluate(() => history.length)).toBe(historyBefore);
});

interface NamingAudit {
  unnamedControls: string[];
  unlabeledFields: string[];
  duplicateIds: string[];
}

async function auditAccessibleNames(page: Page): Promise<NamingAudit> {
  return page.evaluate(() => {
    const isVisible = (el: Element): boolean => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      return Array.from(el.getClientRects()).some((rect) => rect.width > 0 && rect.height > 0);
    };
    const labelledByText = (el: Element): string => {
      const ids = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/).filter(Boolean);
      return ids
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim();
    };
    const describe = (el: Element): string => {
      const testId = (el as HTMLElement).dataset.testid;
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${testId ? `[data-testid="${testId}"]` : ''}`;
    };
    const unnamedControls: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, a[href]'))) {
      if (!isVisible(el)) {
        continue;
      }
      const name =
        (el.getAttribute('aria-label') ?? '').trim() ||
        labelledByText(el) ||
        ((el as HTMLElement).innerText ?? '').trim();
      if (!name) {
        unnamedControls.push(describe(el));
      }
    }
    const unlabeledFields: string[] = [];
    for (const el of Array.from(document.querySelectorAll('input, select, textarea'))) {
      if (!isVisible(el)) {
        continue;
      }
      const aria = (el.getAttribute('aria-label') ?? '').trim();
      const labelledBy = labelledByText(el);
      const labels = 'labels' in el ? (el as HTMLInputElement).labels : null;
      const labelText = labels
        ? Array.from(labels)
            .map((label) => (label.textContent ?? '').trim())
            .join(' ')
            .trim()
        : '';
      const wrapped = el.closest('label')?.textContent?.trim() ?? '';
      if (!aria && !labelledBy && !labelText && !wrapped) {
        unlabeledFields.push(describe(el));
      }
    }
    const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
    const seen = new Set<string>();
    const duplicateIds = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) {
        duplicateIds.add(id);
      }
      seen.add(id);
    }
    return {
      unnamedControls,
      unlabeledFields,
      duplicateIds: [...duplicateIds],
    };
  });
}

interface TabFocusAudit {
  description: string;
  interactive: boolean;
  visibleOk: boolean;
  indicator: boolean;
  outline: string;
  nextOutline: string;
}

async function inspectFocused(page: Page): Promise<TabFocusAudit | null> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) {
      return null;
    }
    const testId = el.dataset.testid;
    const description = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${testId ? `[data-testid="${testId}"]` : ''}`;
    const interactive = el.matches(
      'a[href], button, input, select, textarea, [tabindex], [role="switch"], [role="tab"], [contenteditable="true"]',
    );
    const style = getComputedStyle(el);
    const ownRect = Array.from(el.getClientRects()).some((rect) => rect.width > 0 && rect.height > 0);
    const visibleOk =
      ownRect && style.display !== 'none' && style.visibility !== 'hidden';
    const ownOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
    const next = el.nextElementSibling;
    const nextStyle = next ? getComputedStyle(next) : null;
    const nextRect = next
      ? Array.from(next.getClientRects()).some((rect) => rect.width > 0 && rect.height > 0)
      : false;
    const nextOutline =
      nextStyle !== null &&
      nextStyle.display !== 'none' &&
      nextStyle.visibility !== 'hidden' &&
      nextStyle.outlineStyle !== 'none' &&
      parseFloat(nextStyle.outlineWidth) >= 2;
    const isRadio = el instanceof HTMLInputElement && el.type === 'radio';
    const effectiveVisible = isRadio ? visibleOk || nextRect : visibleOk;
    const effectiveIndicator = isRadio ? nextOutline : ownOutline || nextOutline;
    return {
      description,
      interactive,
      visibleOk: effectiveVisible,
      indicator: effectiveIndicator,
      outline: `${style.outlineStyle} ${style.outlineWidth}`,
      nextOutline: nextStyle ? `${nextStyle.outlineStyle} ${nextStyle.outlineWidth}` : 'none',
    };
  });
}

async function auditTabFocus(
  page: Page,
  maxTabs: number,
): Promise<{ visited: TabFocusAudit[]; failures: string[] }> {
  const visited: TabFocusAudit[] = [];
  const failures: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press('Tab');
    const info = await inspectFocused(page);
    if (!info) {
      if (visited.length > 0) {
        break;
      }
      failures.push(`tab ${i + 1}: focus left interactive elements`);
      break;
    }
    if (seen.has(info.description)) {
      break;
    }
    seen.add(info.description);
    visited.push(info);
    if (!info.interactive) {
      failures.push(`${info.description}: not an interactive control`);
    }
    if (!info.visibleOk) {
      failures.push(`${info.description}: hidden or zero-size focus target`);
    }
    if (!info.indicator) {
      failures.push(
        `${info.description}: no visible focus outline (outline=${info.outline}, next=${info.nextOutline})`,
      );
    }
  }
  if (visited.length === 0) {
    failures.push('no focusable elements were reached');
  }
  return { visited, failures };
}

test('accessible naming, keyboard focus, and Space on both pages', async ({ page }) => {
  test.setTimeout(90_000);

  await page.goto('/', { waitUntil: 'networkidle' });
  await waitForFonts(page);
  const landingChecks: NamingAudit[] = [];
  landingChecks.push(await auditAccessibleNames(page));
  await scrollLandingTo(page, 0.34);
  await expect(page.getByTestId('landing-station-switch')).toHaveAttribute('data-active', 'true');
  landingChecks.push(await auditAccessibleNames(page));
  await scrollLandingTo(page, 0.91);
  await expect(page.getByTestId('landing-station-export')).toHaveAttribute('data-active', 'true');
  landingChecks.push(await auditAccessibleNames(page));
  for (const audit of landingChecks) {
    expect(audit.unnamedControls).toEqual([]);
    expect(audit.unlabeledFields).toEqual([]);
    expect(audit.duplicateIds).toEqual([]);
  }

  await page.goto('/', { waitUntil: 'networkidle' });
  const landingFocus = await auditTabFocus(page, 18);
  expect(landingFocus.failures).toEqual([]);
  expect(landingFocus.visited.length).toBeGreaterThan(0);

  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
  await page.keyboard.press('Space');
  await expect(page.getByTestId('landing-status')).toHaveText(/^Playing \d+ ms$/);
  await expect(page.getByTestId('landing-status')).toHaveText('Ready', { timeout: 3000 });

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await waitForFonts(page);
  const studioAudit = await auditAccessibleNames(page);
  expect(studioAudit.unnamedControls).toEqual([]);
  expect(studioAudit.unlabeledFields).toEqual([]);
  expect(studioAudit.duplicateIds).toEqual([]);

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  const studioFocus = await auditTabFocus(page, 30);
  expect(studioFocus.failures).toEqual([]);
  expect(studioFocus.visited.length).toBeGreaterThan(0);

  await page.goto('/studio/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
  await page.keyboard.press('Space');
  await expect(page.getByTestId('status')).toHaveText(/^Playing \d+ ms$/);
  await expect(page.getByTestId('status')).toHaveText('Ready', { timeout: 3000 });
});

function findFiles(dir: string, extension: string): string[] {
  const absolute = join(process.cwd(), dir);
  return (readdirSync(absolute, { recursive: true }) as string[])
    .map(String)
    .filter((name) => name.endsWith(extension))
    .map((name) => join(dir, name));
}

test('public-file hygiene keeps AI files ignored and shipped copy clean', () => {
  test.setTimeout(60_000);
  const tracked = execFileSync('git', ['ls-files'], { cwd: process.cwd(), encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const forbiddenTracked = tracked.filter(
    (file) =>
      file.startsWith('.ai/') ||
      file === 'AGENTS.md' ||
      file === 'CLAUDE.md' ||
      file === 'GEMINI.md' ||
      file === '.scrollcraft.json' ||
      file.startsWith('docs/superpowers/') ||
      file.startsWith('scrollcraft/'),
  );
  expect(forbiddenTracked).toEqual([]);

  for (const ignoredPath of [
    '.ai/superpowers/specs/2026-12-17-tock-design.md',
    'AGENTS.md',
    'CLAUDE.md',
    '.scrollcraft.json',
    'docs/superpowers/x',
  ]) {
    expect(
      () =>
        execFileSync('git', ['check-ignore', '-q', ignoredPath], {
          cwd: process.cwd(),
          stdio: 'ignore',
        }),
      `${ignoredPath} should be ignored`,
    ).not.toThrow();
  }

  const sourceFiles = [
    'index.html',
    'studio/index.html',
    ...findFiles('src', '.ts').filter((file) => !file.includes('/vendor/')),
    ...readdirSync(join(process.cwd(), 'src', 'styles'))
      .filter((name) => name.endsWith('.css'))
      .map((name) => join('src', 'styles', name)),
    'public/THIRD_PARTY_NOTICES.md',
  ];

  const bannedLandingDevices = /data-sc-(?:spotlight|scrub|kinetic|drift)/;
  for (const file of sourceFiles) {
    const content = readFileSync(join(process.cwd(), file), 'utf8');
    expect(content, `${file} contains an em dash`).not.toContain('\u2014');
    expect(content, `${file} contains transition: all`).not.toMatch(/transition\s*:\s*all/i);
    if (file === 'index.html' || file === 'src/styles/landing.css' || file === 'src/landing/main.ts') {
      expect(content, `${file} contains a banned landing data-sc device`).not.toMatch(bannedLandingDevices);
    }
  }

  const distHtmlFiles = ['dist/index.html', 'dist/studio/index.html'];
  const distAssets = [...findFiles('dist/assets', '.css'), ...findFiles('dist/assets', '.js')];
  const allowedDestinations =
    /^https:\/\/(?:github\.com\/daydreamingprince\/tock(?:\/|$)|daydreamingprince\.github\.io\/tock(?:\/|$))/;
  for (const file of [...distHtmlFiles, ...distAssets]) {
    const content = readFileSync(join(process.cwd(), file), 'utf8');
    const urls = (content.match(/https?:\/\/[^\s"'<>)]+/g) ?? []).filter(
      (url) => !url.startsWith('http://www.w3.org/') && !allowedDestinations.test(url),
    );
    expect(urls, `${file} contains an unexpected external URL`).toEqual([]);
  }
  for (const file of [...distHtmlFiles, ...findFiles('dist/assets', '.css')]) {
    const content = readFileSync(join(process.cwd(), file), 'utf8');
    expect(content, `${file} loads an external script, image, or stylesheet`).not.toMatch(
      /<(?:script|img|iframe|source|video|audio)[^>]+(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i,
    );
    expect(content, `${file} loads an external preload or stylesheet`).not.toMatch(
      /<link[^>]+rel\s*=\s*["'](?:stylesheet|preload|preconnect|modulepreload)["'][^>]+href\s*=\s*["']\s*(?:https?:)?\/\//i,
    );
    expect(content, `${file} references an external CSS url`).not.toMatch(
      /url\(\s*["']?\s*(?:https?:)?\/\//i,
    );
  }
});

test('launch files and public metadata are present and consistent', () => {
  const root = process.cwd();
  const read = (file: string): string => readFileSync(join(root, file), 'utf8');
  const exists = (file: string): boolean => existsSync(join(root, file));

  const docs = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'LICENSE'];
  const visibleCopy = ['index.html', 'studio/index.html'];
  for (const file of docs) {
    expect(exists(file), `${file} exists`).toBe(true);
    expect(read(file), `${file} contains an em dash`).not.toContain('\u2014');
  }
  const hype =
    /supercharge|seamless|effortless|revolutionary|unleash|game[-\s]?changer|blazing|10x|cutting[-\s]?edge|next[-\s]?level|empower|elevate|trusted by/i;
  for (const file of [...docs, ...visibleCopy]) {
    expect(read(file), `${file} contains a banned hype phrase`).not.toMatch(hype);
  }

  const ciPath = '.github/workflows/ci.yml';
  expect(exists(ciPath), 'CI workflow exists').toBe(true);
  expect(exists('.github/workflows/pages.yml'), 'Pages workflow exists').toBe(true);
  const ci = read(ciPath);
  for (const command of ['npm run typecheck', 'npm run build', 'npm run test:e2e']) {
    expect(ci, `CI runs ${command}`).toContain(command);
  }
  expect(ci).toContain('chromium webkit');

  const pkg = JSON.parse(read('package.json')) as {
    version?: string;
    private?: boolean;
    license?: string;
    dependencies?: Record<string, string>;
  };
  expect(pkg.version).toBe('0.2.0');
  expect(pkg.private).toBe(true);
  expect(pkg.license).toBe('MIT');
  expect(pkg.dependencies ?? {}).toEqual({});
  const lock = JSON.parse(read('package-lock.json')) as {
    version?: string;
    packages?: Record<string, { version?: string }>;
  };
  expect(lock.version).toBe('0.2.0');
  expect(lock.packages?.['']?.version).toBe('0.2.0');

  const license = read('LICENSE');
  expect(license.startsWith('MIT License')).toBe(true);
  expect(license).toContain('Copyright (c) 2026 daydreamingprince');

  const png = readFileSync(join(root, 'public/social-preview.png'));
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
  expect(png.readUInt32BE(16), 'social preview width').toBe(1280);
  expect(png.readUInt32BE(20), 'social preview height').toBe(640);

  expect(exists('docs/media/tock-demo.gif'), 'demo GIF exists').toBe(true);
  const gif = readFileSync(join(root, 'docs/media/tock-demo.gif'));
  expect(gif.subarray(0, 6).toString('ascii')).toBe('GIF89a');
  expect(statSync(join(root, 'docs/media/tock-demo.gif')).size).toBeLessThanOrEqual(5 * 1024 * 1024);

  const readme = read('README.md');
  for (const reference of ['docs/media/tock-demo.gif', 'LICENSE', 'CONTRIBUTING.md', 'CHANGELOG.md']) {
    expect(readme, `README references ${reference}`).toContain(reference);
    expect(exists(reference), `${reference} exists`).toBe(true);
  }
});
