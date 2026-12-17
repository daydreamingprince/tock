export function byTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.querySelector<T>(`[data-testid="${id}"]`);
  if (!element) {
    throw new Error(`Missing required element with data-testid="${id}".`);
  }
  return element;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required element with id="${id}".`);
  }
  return element as T;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNumber(value: number, digits = 0): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const safeDigits = Math.min(6, Math.max(0, Math.round(digits)));
  return value.toFixed(safeDigits);
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (min > max) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function linearToLog(value: number, min: number, max: number): number {
  const t = clamp(value, 0, 1);
  if (!(min > 0) || !(max > min)) {
    return min + (max - min) * t;
  }
  return min * (max / min) ** t;
}

export function logToLinear(value: number, min: number, max: number): number {
  if (!(min > 0) || !(max > min)) {
    return 0;
  }
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value <= min) {
    return 0;
  }
  if (value >= max) {
    return 1;
  }
  return clamp(Math.log(value / min) / Math.log(max / min), 0, 1);
}
