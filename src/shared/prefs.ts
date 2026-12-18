export interface TockPrefs {
  previewVolume: number;
  previewMuted: boolean;
  spacePlays: boolean;
}

export const PREFS_KEY = 'tock.prefs.v1';

export const DEFAULT_PREFS: TockPrefs = {
  previewVolume: 1,
  previewMuted: false,
  spacePlays: true,
};

const LOAD_ERROR =
  'Saved preferences could not be read from this browser. Defaults are in use. Check browser storage permissions, then reload.';
const SAVE_ERROR =
  'Could not save preferences on this device. Check browser storage permissions or clear space, then try again.';
const UNAVAILABLE_ERROR =
  'Browser storage is not available, so preferences were not saved. Check browser storage permissions, then try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_PREFS.previewVolume;
  }
  return Math.min(1, Math.max(0, value));
}

function normalizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizePrefs(input: unknown): TockPrefs {
  if (!isRecord(input)) {
    return { ...DEFAULT_PREFS };
  }
  return {
    previewVolume: normalizeVolume(input.previewVolume),
    previewMuted: normalizeBoolean(input.previewMuted, DEFAULT_PREFS.previewMuted),
    spacePlays: normalizeBoolean(input.spacePlays, DEFAULT_PREFS.spacePlays),
  };
}

export function loadPrefs(): { prefs: TockPrefs; error: string | null } {
  try {
    if (typeof localStorage === 'undefined') {
      return { prefs: { ...DEFAULT_PREFS }, error: null };
    }
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw === null) {
      return { prefs: { ...DEFAULT_PREFS }, error: null };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { prefs: { ...DEFAULT_PREFS }, error: LOAD_ERROR };
    }
    if (!isRecord(parsed)) {
      return { prefs: { ...DEFAULT_PREFS }, error: LOAD_ERROR };
    }
    return { prefs: normalizePrefs(parsed), error: null };
  } catch {
    return { prefs: { ...DEFAULT_PREFS }, error: LOAD_ERROR };
  }
}

export function savePrefs(prefs: TockPrefs): { ok: boolean; error: string | null } {
  try {
    if (typeof localStorage === 'undefined') {
      return { ok: false, error: UNAVAILABLE_ERROR };
    }
    const normalized = normalizePrefs(prefs);
    localStorage.setItem(PREFS_KEY, JSON.stringify(normalized));
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: SAVE_ERROR };
  }
}
