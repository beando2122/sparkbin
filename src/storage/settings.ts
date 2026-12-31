import type { AIProviderId, AppSettings } from '../types';

export const SETTINGS_STORAGE_KEY = 'sparkbin.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'gemini',
  geminiApiKey: '',
  openaiApiKey: '',
  safariContinueDismissed: false,
};

function isValidProvider(value: unknown): value is AIProviderId {
  return value === 'gemini' || value === 'openai' || value === 'demo';
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      provider: isValidProvider(parsed.provider) ? parsed.provider : DEFAULT_SETTINGS.provider,
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      openaiApiKey: typeof parsed.openaiApiKey === 'string' ? parsed.openaiApiKey : '',
      safariContinueDismissed: Boolean(parsed.safariContinueDismissed),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: AppSettings): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
}

export function getActiveApiKey(settings: AppSettings): string {
  if (settings.provider === 'gemini') return settings.geminiApiKey.trim();
  if (settings.provider === 'openai') return settings.openaiApiKey.trim();
  return '';
}

export function isStandaloneDisplayMode(win: Window = window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof win.matchMedia === 'function') {
    return win.matchMedia('(display-mode: standalone)').matches;
  }
  return false;
}

export function isIosSafariBrowser(win: Window = window): boolean {
  if (isStandaloneDisplayMode(win)) return false;
  const ua = win.navigator?.userAgent ?? '';
  return /iPhone|iPad|iPod/i.test(ua);
}
