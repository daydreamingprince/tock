import { clampPatch, type TockPatch } from '../audio/patch';

export interface SavedPreset {
  id: string;
  name: string;
  patch: TockPatch;
  updatedAt: number;
}

export const SAVED_PRESETS_KEY = 'tock.presets.v1';
export const MAX_SAVED_PRESETS = 24;

const LOAD_ERROR = 'Saved presets could not be read from this browser. Your current patch still works, and new saves may still succeed.';
const SAVE_ERROR = 'Could not save presets on this device. Check browser storage permissions or clear space, then try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateEntry(value: unknown): SavedPreset | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.id !== 'string' || value.id.trim().length === 0) {
    return null;
  }
  if (!isRecord(value.patch)) {
    return null;
  }
  let patch: TockPatch;
  try {
    patch = clampPatch(value.patch);
  } catch {
    return null;
  }
  const rawName = typeof value.name === 'string' ? value.name.trim() : patch.name;
  const name = (rawName || patch.name).slice(0, 40);
  if (!name) {
    return null;
  }
  const updatedAt =
    typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : Date.now();
  return { id: value.id.trim().slice(0, 80), name, patch, updatedAt };
}

export function loadSavedPresets(): { presets: SavedPreset[]; error: string | null } {
  try {
    if (typeof localStorage === 'undefined') {
      return { presets: [], error: null };
    }
    const raw = localStorage.getItem(SAVED_PRESETS_KEY);
    if (raw === null) {
      return { presets: [], error: null };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { presets: [], error: LOAD_ERROR };
    }
    if (!Array.isArray(parsed)) {
      return { presets: [], error: LOAD_ERROR };
    }
    const presets: SavedPreset[] = [];
    const seenIds = new Set<string>();
    for (const entry of parsed) {
      const valid = validateEntry(entry);
      if (!valid || seenIds.has(valid.id)) {
        continue;
      }
      seenIds.add(valid.id);
      presets.push(valid);
      if (presets.length >= MAX_SAVED_PRESETS) {
        break;
      }
    }
    return { presets, error: null };
  } catch {
    return { presets: [], error: LOAD_ERROR };
  }
}

export function saveSavedPresets(presets: SavedPreset[]): { ok: boolean; error: string | null } {
  try {
    if (typeof localStorage === 'undefined') {
      return { ok: false, error: SAVE_ERROR };
    }
    const capped = presets.slice(0, MAX_SAVED_PRESETS);
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(capped));
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: SAVE_ERROR };
  }
}
