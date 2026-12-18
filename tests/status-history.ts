import { expect, type Page } from '@playwright/test';

type StatusHolder = {
  __statusHistory?: string[];
  __statusMark?: number;
};

type ExpectPlayingOptions = {
  pattern?: RegExp;
  timeout?: number;
};

const PLAYING_PATTERN = /^Playing \d+ ms$/;
const STATUS_SELECTOR = '[data-testid="landing-status"], [data-testid="status"]';

/**
 * Record every transition of the page's status element from document start so
 * assertions can observe short-lived "Playing N ms" states that finish before
 * a polling assertion samples the DOM. Capture-phase interaction listeners
 * snapshot the history length before each action, giving expectPlaying a
 * baseline that survives the status returning to Ready.
 */
export async function installStatusHistory(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const selector = '[data-testid="landing-status"], [data-testid="status"]';
    const holder = window as unknown as StatusHolder;
    if (holder.__statusHistory) {
      return;
    }
    const history: string[] = [];
    holder.__statusHistory = history;
    holder.__statusMark = 0;

    const mark = (): void => {
      holder.__statusMark = history.length;
    };
    window.addEventListener('pointerdown', mark, true);
    window.addEventListener('keydown', mark, true);
    window.addEventListener('click', mark, true);

    let attached = false;
    const attach = (): boolean => {
      if (attached) {
        return true;
      }
      const element = document.querySelector(selector);
      if (!element) {
        return false;
      }
      attached = true;
      const record = (): void => {
        const text = (element.textContent ?? '').trim();
        if (history[history.length - 1] !== text) {
          history.push(text);
        }
      };
      new MutationObserver(record).observe(element, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      record();
      return true;
    };

    if (!attach()) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => attach(), { once: true });
      } else {
        attach();
      }
    }
  });
}

export async function statusHistory(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const holder = window as unknown as StatusHolder;
    return [...(holder.__statusHistory ?? [])];
  });
}

async function statusHistorySinceMark(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const holder = window as unknown as StatusHolder;
    const history = holder.__statusHistory ?? [];
    const mark = holder.__statusMark ?? 0;
    return history.slice(mark);
  });
}

export async function statusText(page: Page, testId?: string): Promise<string> {
  const locator = testId
    ? page.getByTestId(testId)
    : page.locator(STATUS_SELECTOR).first();
  return ((await locator.textContent()) ?? '').trim();
}

export async function expectPlaying(
  page: Page,
  patternOrOptions: RegExp | ExpectPlayingOptions = PLAYING_PATTERN,
  maybeOptions: ExpectPlayingOptions = {},
): Promise<void> {
  const pattern =
    patternOrOptions instanceof RegExp ? patternOrOptions : (patternOrOptions.pattern ?? PLAYING_PATTERN);
  const options = patternOrOptions instanceof RegExp ? maybeOptions : patternOrOptions;
  await expect
    .poll(
      async () => {
        const entries = await statusHistorySinceMark(page);
        return entries.some((text) => pattern.test(text));
      },
      {
        timeout: options.timeout ?? 3000,
        intervals: [20, 25, 50, 100],
        message: `Expected a status transition after the last action matching ${pattern}`,
      },
    )
    .toBe(true);
}

export async function expectReady(
  page: Page,
  options: { testId?: string; timeout?: number } = {},
): Promise<void> {
  await expect
    .poll(() => statusText(page, options.testId), {
      timeout: options.timeout ?? 3000,
      intervals: [25, 50, 100, 200],
    })
    .toBe('Ready');
}
