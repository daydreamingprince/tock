import { byId, byTestId } from '../shared/dom';

export interface TesterOptions {
  onAction: (action: string) => void | Promise<void>;
}

const TOAST_DURATION_MS = 2600;
const TOAST_TEXT = 'Patch saved to this device.';

export function initContextTester(options: TesterOptions): { dispose(): void } {
  const toggle = byTestId<HTMLButtonElement>('test-toggle');
  const toggleState = toggle.querySelector<HTMLElement>('.switch__state');
  const checkbox = byTestId<HTMLInputElement>('test-checkbox');
  const note = byId<HTMLElement>('test-note');
  const primary = byTestId<HTMLButtonElement>('test-button');
  const toastTrigger = byTestId<HTMLButtonElement>('test-toast-trigger');
  const toast = byTestId<HTMLElement>('toast');
  const toastText = byId<HTMLElement>('toast-text');
  const toastDismiss = byTestId<HTMLButtonElement>('toast-dismiss');
  const tablist = byTestId<HTMLElement>('test-tabs');
  const tabs = [0, 1, 2].map((index) => byTestId<HTMLButtonElement>(`test-tab-${index}`));
  const panels = [0, 1, 2].map((index) => byId<HTMLElement>(`test-panel-${index}`));

  let toastTimer: number | null = null;
  let disposed = false;

  const act = (action: string): void => {
    if (disposed) {
      return;
    }
    try {
      const result = options.onAction(action);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          // Playback errors are surfaced by the caller's status region.
        });
      }
    } catch {
      // Keep the tester usable if a handler throws.
    }
  };

  const clearToastTimer = (): void => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
  };

  const hideToast = (): void => {
    clearToastTimer();
    toast.hidden = true;
  };

  const showToast = (): void => {
    clearToastTimer();
    toastText.textContent = TOAST_TEXT;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      if (!disposed) {
        toast.hidden = true;
      }
    }, TOAST_DURATION_MS);
  };

  const selectTab = (index: number, focus: boolean): void => {
    const next = ((index % tabs.length) + tabs.length) % tabs.length;
    tabs.forEach((tab, i) => {
      const selected = i === next;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
      const panel = panels[i];
      if (panel) {
        panel.hidden = !selected;
      }
    });
    if (focus) {
      tabs[next]?.focus();
    }
  };

  const onToggle = (): void => {
    const next = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', next ? 'true' : 'false');
    if (toggleState) {
      toggleState.textContent = next ? 'On' : 'Off';
    }
    act('toggle');
  };

  const onCheckbox = (): void => {
    note.hidden = !checkbox.checked;
    act('checkbox');
  };

  const onPrimary = (): void => {
    act('primary');
  };

  const onToastTrigger = (): void => {
    showToast();
    act('toast');
  };

  const onToastDismiss = (): void => {
    hideToast();
  };

  const tabListeners: Array<{ el: HTMLButtonElement; click: () => void; keydown: (event: KeyboardEvent) => void }> =
    tabs.map((tab, index) => {
      const click = (): void => {
        selectTab(index, false);
        act('tab');
      };
      const keydown = (event: KeyboardEvent): void => {
        let nextIndex: number | null = null;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          nextIndex = index + 1;
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          nextIndex = index - 1;
        } else if (event.key === 'Home') {
          nextIndex = 0;
        } else if (event.key === 'End') {
          nextIndex = tabs.length - 1;
        }
        if (nextIndex === null) {
          return;
        }
        event.preventDefault();
        selectTab(nextIndex, true);
        act('tab');
      };
      return { el: tab, click, keydown };
    });

  toggle.addEventListener('click', onToggle);
  checkbox.addEventListener('change', onCheckbox);
  primary.addEventListener('click', onPrimary);
  toastTrigger.addEventListener('click', onToastTrigger);
  toastDismiss.addEventListener('click', onToastDismiss);
  for (const entry of tabListeners) {
    entry.el.addEventListener('click', entry.click);
    entry.el.addEventListener('keydown', entry.keydown);
  }
  tablist.setAttribute('aria-orientation', 'horizontal');

  return {
    dispose(): void {
      disposed = true;
      clearToastTimer();
      toggle.removeEventListener('click', onToggle);
      checkbox.removeEventListener('change', onCheckbox);
      primary.removeEventListener('click', onPrimary);
      toastTrigger.removeEventListener('click', onToastTrigger);
      toastDismiss.removeEventListener('click', onToastDismiss);
      for (const entry of tabListeners) {
        entry.el.removeEventListener('click', entry.click);
        entry.el.removeEventListener('keydown', entry.keydown);
      }
      toast.hidden = true;
    },
  };
}
