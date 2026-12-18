import { test, expect, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateAutoWireHelper, generateVanillaHelper } from '../src/audio/snippet';
import { getStarter } from '../src/audio/presets';

const tmpDir = join(process.cwd(), '.ai', 'tmp');
const softTap = getStarter('soft-tap');

test.beforeAll(() => {
  mkdirSync(tmpDir, { recursive: true });
});

function transpile(source: string, name: string): string {
  const dir = join(tmpDir, `helper-runtime-${name}`);
  const outDir = join(dir, 'out');
  mkdirSync(outDir, { recursive: true });
  const filePath = join(dir, `${name}.ts`);
  writeFileSync(filePath, `${source}\n`, 'utf8');
  const tsc = join(process.cwd(), 'node_modules', '.bin', 'tsc');
  const result = spawnSync(
    tsc,
    [
      '--strict',
      '--target',
      'ES2022',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      '--lib',
      'ES2022,DOM',
      '--outDir',
      outDir,
      filePath,
    ],
    { cwd: tmpdir(), encoding: 'utf8' },
  );
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  expect(result.status, `${name}: ${output}`).toBe(0);
  const emitted = readdirSync(outDir).find((entry) => entry.endsWith('.js'));
  expect(emitted, `${name} emitted js`).toBeDefined();
  return readFileSync(join(outDir, emitted ?? `${name}.js`), 'utf8');
}

async function installAudioWrappers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any;
    const Original = w.AudioContext as typeof AudioContext;

    w.__ctxCount = 0;
    w.__oscCount = 0;

    w.AudioContext = class extends Original {
      constructor() {
        super();
        w.__ctxCount += 1;
      }
    };

    const originalStart = OscillatorNode.prototype.start;
    w.__originalStart = originalStart;
    OscillatorNode.prototype.start = function patchedStart(this: OscillatorNode, ...args: Parameters<typeof originalStart>) {
      w.__oscCount += 1;
      return originalStart.apply(this, args);
    };
  });
}

async function restoreAudioWrappers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any;
    if (w.__originalStart) {
      OscillatorNode.prototype.start = w.__originalStart;
    }
  });
}

async function importHelper(page: Page, js: string): Promise<void> {
  await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    (window as any).__helper = await import(url);
    URL.revokeObjectURL(url);
  }, js);
}

const sleep = (page: Page, ms: number) => page.waitForTimeout(ms);

test('vanilla helper reuses one context, throttles concurrent bursts, and tolerates missing Web Audio', async ({
  page,
  context,
}) => {
  expect(softTap).toBeDefined();
  const js = transpile(generateVanillaHelper(softTap!.patch), 'vanilla');

  await page.goto('/');
  await installAudioWrappers(page);
  await importHelper(page, js);

  const shapes = await page.evaluate(() => {
    const helper = (window as any).__helper;
    return {
      unlockTock: typeof helper.unlockTock,
      playTockNow: typeof helper.playTockNow,
      bindTock: typeof helper.bindTock,
    };
  });
  expect(shapes).toEqual({ unlockTock: 'function', playTockNow: 'function', bindTock: 'undefined' });

  // Warm the shared context first: a cold AudioContext constructor can stall
  // long enough to exceed the throttle window in headless Chromium.
  await page.evaluate(async () => {
    const helper = (window as any).__helper;
    await helper.unlockTock();
    await Promise.all([helper.playTockNow(1, 40), helper.playTockNow(1, 40)]);
  });
  await sleep(page, 120);
  const afterBurst = await page.evaluate(() => {
    const w = window as any;
    return { ctx: w.__ctxCount, osc: w.__oscCount };
  });
  expect(afterBurst).toEqual({ ctx: 1, osc: 1 });

  await page.evaluate(async () => {
    const helper = (window as any).__helper;
    await helper.playTockNow(1, 40);
  });
  await sleep(page, 80);
  const afterLaterCall = await page.evaluate(() => (window as any).__oscCount);
  expect(afterLaterCall).toBe(2);
  await restoreAudioWrappers(page);

  const noAudioPage = await context.newPage();
  await noAudioPage.goto('/');
  await noAudioPage.evaluate(() => {
    const w = window as any;
    w.__ctxCount = 0;
    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(window, 'webkitAudioContext', { value: undefined, configurable: true, writable: true });
  });
  await importHelper(noAudioPage, js);
  const missingResult = await noAudioPage.evaluate(async () => {
    const helper = (window as any).__helper;
    let rejected = false;
    try {
      await helper.playTockNow(1, 40);
    } catch {
      rejected = true;
    }
    await helper.playTockNow(0.5, 0);
    return { rejected, ctx: (window as any).__ctxCount };
  });
  expect(missingResult).toEqual({ rejected: false, ctx: 0 });
  await noAudioPage.close();
});

test('autowire helper prewarms on pointerdown, plays on click with throttle, and cleans up idempotently', async ({
  page,
}) => {
  expect(softTap).toBeDefined();
  const js = transpile(generateAutoWireHelper(softTap!.patch), 'autowire');

  await page.goto('/');
  await installAudioWrappers(page);
  await importHelper(page, js);

  const shapes = await page.evaluate(() => {
    const helper = (window as any).__helper;
    return {
      unlockTock: typeof helper.unlockTock,
      playTockNow: typeof helper.playTockNow,
      bindTock: typeof helper.bindTock,
    };
  });
  expect(shapes).toEqual({ unlockTock: 'function', playTockNow: 'function', bindTock: 'function' });

  await page.evaluate(() => {
    const w = window as any;
    const enabled = document.createElement('button');
    enabled.id = 'tock-enabled';
    enabled.setAttribute('data-tock', '');
    enabled.textContent = 'Enabled';
    const disabled = document.createElement('button');
    disabled.id = 'tock-disabled';
    disabled.setAttribute('data-tock', '');
    disabled.disabled = true;
    disabled.textContent = 'Disabled';
    const div = document.createElement('div');
    div.id = 'tock-div';
    div.setAttribute('data-tock', '');
    div.textContent = 'Div';
    document.body.append(enabled, disabled, div);
    w.__unbind = w.__helper.bindTock(document);
    w.__pointerdown = (id: string) =>
      document.getElementById(id)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    w.__click = (id: string, init: MouseEventInit = {}) =>
      document.getElementById(id)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }),
      );
  });

  // Pointerdown alone prewarms the context without scheduling a sound.
  await page.evaluate(() => (window as any).__pointerdown('tock-enabled'));
  await sleep(page, 60);
  const afterPrewarm = await page.evaluate(() => {
    const w = window as any;
    return { ctx: w.__ctxCount, osc: w.__oscCount };
  });
  expect(afterPrewarm).toEqual({ ctx: 1, osc: 0 });

  // Two clicks in the same burst: the 40 ms default throttle blocks the second.
  await page.evaluate(() => {
    const w = window as any;
    w.__click('tock-enabled');
    w.__click('tock-enabled');
  });
  await sleep(page, 80);
  expect(await page.evaluate(() => (window as any).__oscCount)).toBe(1);

  await sleep(page, 70);
  await page.evaluate(() => (window as any).__click('tock-enabled'));
  await sleep(page, 80);
  expect(await page.evaluate(() => (window as any).__oscCount)).toBe(2);

  // Disabled, aria-disabled, and modifier clicks are ignored.
  await sleep(page, 70);
  await page.evaluate(() => {
    const w = window as any;
    w.__click('tock-disabled');
    document.getElementById('tock-div')!.setAttribute('aria-disabled', 'true');
    w.__click('tock-div');
    w.__click('tock-enabled', { ctrlKey: true });
    w.__click('tock-enabled', { shiftKey: true });
  });
  await sleep(page, 80);
  expect(await page.evaluate(() => (window as any).__oscCount)).toBe(2);

  // Cleanup is idempotent and removes both listeners.
  await page.evaluate(() => {
    const w = window as any;
    w.__unbind();
    w.__unbind();
  });
  await sleep(page, 70);
  await page.evaluate(() => {
    const w = window as any;
    w.__pointerdown('tock-enabled');
    w.__click('tock-enabled');
  });
  await sleep(page, 80);
  const afterCleanup = await page.evaluate(() => {
    const w = window as any;
    return { ctx: w.__ctxCount, osc: w.__oscCount };
  });
  expect(afterCleanup).toEqual({ ctx: 1, osc: 2 });
  await restoreAudioWrappers(page);
});
