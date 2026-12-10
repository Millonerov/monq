export type CrossfadeSec = 0 | 3 | 5 | 8;

export const CROSSFADE_OPTIONS: Array<{ value: CrossfadeSec; label: string }> = [
  { value: 0, label: 'Выкл' },
  { value: 3, label: '3с' },
  { value: 5, label: '5с' },
  { value: 8, label: '8с' },
];

export const CROSSFADE_STORAGE_KEY = 'monq_crossfade_v1';

export function loadCrossfadeSec(): CrossfadeSec {
  try {
    const raw = Number(localStorage.getItem(CROSSFADE_STORAGE_KEY));
    if (raw === 0 || raw === 3 || raw === 5 || raw === 8) return raw;
    return 3;
  } catch {
    return 3;
  }
}

export function saveCrossfadeSec(sec: CrossfadeSec): void {
  try {
    localStorage.setItem(CROSSFADE_STORAGE_KEY, String(sec));
  } catch {
    // ignore storage errors
  }
}
