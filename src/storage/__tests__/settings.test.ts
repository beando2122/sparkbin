import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  getActiveApiKey,
  isIosSafariBrowser,
  isStandaloneDisplayMode,
  loadSettings,
  saveSettings,
  SETTINGS_STORAGE_KEY,
} from '../settings';

describe('settings store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns default settings when localStorage is empty', () => {
    expect(loadSettings()).toEqual({
      provider: 'gemini',
      geminiApiKey: '',
      openaiApiKey: '',
      safariContinueDismissed: false,
    });
  });

  it('persists and reloads provider and keys without losing fields', () => {
    const next = {
      provider: 'openai' as const,
      geminiApiKey: 'g-key',
      openaiApiKey: 'o-key',
      safariContinueDismissed: true,
    };
    saveSettings(next);

    expect(loadSettings()).toEqual(next);
    expect(getActiveApiKey(next)).toBe('o-key');
    expect(getActiveApiKey({ ...next, provider: 'gemini' })).toBe('g-key');
    expect(getActiveApiKey({ ...next, provider: 'demo' })).toBe('');
  });

  it('recovers gracefully from corrupt JSON in localStorage', () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, '{not valid json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('detects standalone mode and iOS Safari accurately', () => {
    const makeWin = (opts: { ua: string; standalone?: boolean; displayStandalone?: boolean }): Window =>
      ({
        navigator: { userAgent: opts.ua, standalone: opts.standalone },
        matchMedia: vi.fn().mockReturnValue({ matches: Boolean(opts.displayStandalone) }),
      }) as unknown as Window;

    const desktopWin = makeWin({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' });
    expect(isStandaloneDisplayMode(desktopWin)).toBe(false);
    expect(isIosSafariBrowser(desktopWin)).toBe(false);

    const iosTabWin = makeWin({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      standalone: false,
      displayStandalone: false,
    });
    expect(isStandaloneDisplayMode(iosTabWin)).toBe(false);
    expect(isIosSafariBrowser(iosTabWin)).toBe(true);

    const iosHomeWin = makeWin({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      standalone: true,
      displayStandalone: false,
    });
    expect(isStandaloneDisplayMode(iosHomeWin)).toBe(true);
    expect(isIosSafariBrowser(iosHomeWin)).toBe(false);
  });
});
