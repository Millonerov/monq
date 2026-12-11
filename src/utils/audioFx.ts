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
    const raw = localStorage.getItem(CROSSFADE_STORAGE_KEY);
    if (raw === null || raw === '') return 0;
    const num = Number(raw);
    if (num === 0 || num === 3 || num === 5 || num === 8) return num;
    return 0;
  } catch {
    return 0;
  }
}

export function saveCrossfadeSec(sec: CrossfadeSec): void {
  try {
    localStorage.setItem(CROSSFADE_STORAGE_KEY, String(sec));
  } catch {
    // ignore storage errors
  }
}
