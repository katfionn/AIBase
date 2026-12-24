export type PerformanceMode = 'high' | 'low';

export interface UiPreferences {
  perfMode: PerformanceMode;
  uiScale: number; // percentage: 85 - 120, default 100
  fontScale: number; // percentage: 85 - 125, default 100
}

const KEY_PERF_MODE = 'aibase_perf_mode';
const KEY_UI_SCALE = 'aibase_ui_scale';
const KEY_FONT_SCALE = 'aibase_font_scale';

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  perfMode: 'high',
  uiScale: 100,
  fontScale: 100,
};

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function loadUiPreferences(): UiPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_UI_PREFERENCES };
  try {
    const rawPerf = window.localStorage.getItem(KEY_PERF_MODE);
    const perfMode: PerformanceMode = rawPerf === 'low' ? 'low' : 'high';
    const rawUi = Number(window.localStorage.getItem(KEY_UI_SCALE) || 100);
    const rawFont = Number(window.localStorage.getItem(KEY_FONT_SCALE) || 100);
    return {
      perfMode,
      uiScale: clamp(rawUi, 85, 120, 100),
      fontScale: clamp(rawFont, 85, 125, 100),
    };
  } catch {
    return { ...DEFAULT_UI_PREFERENCES };
  }
}

export function savePerformanceMode(perfMode: PerformanceMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY_PERF_MODE, perfMode);
  } catch {
    // ignore storage quota errors
  }
  applyUiPreferencesToDom({ ...loadUiPreferences(), perfMode });
}

export function saveInterfaceScalePreferences(uiScale: number, fontScale: number): UiPreferences {
  const next: UiPreferences = {
    ...loadUiPreferences(),
    uiScale: clamp(uiScale, 85, 120, 100),
    fontScale: clamp(fontScale, 85, 125, 100),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEY_UI_SCALE, String(next.uiScale));
      window.localStorage.setItem(KEY_FONT_SCALE, String(next.fontScale));
    } catch {
      // ignore storage errors
    }
  }
  applyUiPreferencesToDom(next);
  return next;
}

export function applyUiPreferencesToDom(prefs?: UiPreferences): UiPreferences {
  const effective = prefs || loadUiPreferences();
  if (typeof document === 'undefined') return effective;

  const root = document.documentElement;
  const body = document.body;

  root.dataset.perf = effective.perfMode;
  if (body) {
    body.classList.toggle('eco-mode', effective.perfMode === 'low');
  }

  // Apply root font scale cleanly (Tailwind rem units respond naturally)
  root.style.fontSize = `${(16 * effective.fontScale) / 100}px`;
  root.style.setProperty('--og-ui-scale', String(effective.uiScale / 100));

  // Apply UI zoom scale on #root when not 100%
  const appRoot = document.getElementById('root');
  if (appRoot) {
    if (effective.uiScale === 100) {
      appRoot.style.zoom = '';
    } else {
      appRoot.style.zoom = `${effective.uiScale}%`;
    }
  }

  return effective;
}
