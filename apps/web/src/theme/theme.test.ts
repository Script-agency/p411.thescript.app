import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_THEME,
  THEME_COLORS,
  THEME_OPTIONS,
  THEME_STORAGE_EVENT,
  THEME_STORAGE_KEY,
  applyTheme,
  getServerThemeSnapshot,
  getStoredThemeSnapshot,
  isThemePreference,
  normalizeThemePreference,
  notifyThemeStorageChange,
  parseThemePreference,
  readStoredTheme,
  resolveTheme,
  subscribeToThemeStorage,
  systemPrefersLight,
  writeStoredTheme,
  type ThemeStorage,
} from './theme';

function createStorage(initial: Record<string, string> = {}): ThemeStorage & {
  values: Record<string, string>;
} {
  const values = { ...initial };

  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

function createFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>();

  return {
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      const bucket = listeners.get(type) ?? new Set<EventListener>();
      bucket.add(listener);
      listeners.set(type, bucket);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    }),
    dispatchEvent: vi.fn((event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) {
        listener(event);
      }

      return true;
    }),
    listeners,
  };
}

describe('theme utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to dark and validates only dark, light and system', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(isThemePreference('dark')).toBe(true);
    expect(isThemePreference('light')).toBe(true);
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('sepia')).toBe(false);
    expect(isThemePreference(null)).toBe(false);
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('LIGHT')).toBeNull();
    expect(parseThemePreference(' light ')).toBeNull();
    expect(normalizeThemePreference(undefined)).toBe('dark');
    expect(normalizeThemePreference(null)).toBe('dark');
    expect(normalizeThemePreference('invalid')).toBe('dark');
    expect(normalizeThemePreference('system')).toBe('system');
    expect(THEME_OPTIONS).toEqual([
      { value: 'dark', label: 'Тёмная' },
      { value: 'light', label: 'Светлая' },
      { value: 'system', label: 'Системная' },
    ]);
    expect(THEME_COLORS).toEqual({ dark: '#090b10', light: '#f3f5f9' });
  });

  it('reads valid stored values and ignores missing or invalid ones', () => {
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'dark' }))).toBe('dark');
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'light' }))).toBe('light');
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'system' }))).toBe('system');
    expect(readStoredTheme(createStorage())).toBeNull();
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'sepia' }))).toBeNull();
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'DARK' }))).toBeNull();
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: 'light ' }))).toBeNull();
    expect(readStoredTheme(null)).toBeNull();
  });

  it('survives unavailable storage when reading and writing', () => {
    const brokenStorage: ThemeStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };

    expect(readStoredTheme(brokenStorage)).toBeNull();
    expect(writeStoredTheme('light', brokenStorage)).toBe(false);
    expect(writeStoredTheme('light', null)).toBe(false);
  });

  it('writes valid preferences and ignores invalid values', () => {
    const storage = createStorage();

    expect(writeStoredTheme('light', storage)).toBe(true);
    expect(storage.values[THEME_STORAGE_KEY]).toBe('light');

    expect(writeStoredTheme('system', storage)).toBe(true);
    expect(storage.values[THEME_STORAGE_KEY]).toBe('system');

    expect(writeStoredTheme('bogus' as never, storage)).toBe(false);
    expect(storage.values[THEME_STORAGE_KEY]).toBe('system');
  });

  it('uses window.localStorage by default and treats it as dark fallback', () => {
    const storage = createStorage();

    vi.stubGlobal('window', { localStorage: storage });

    writeStoredTheme('light');
    expect(storage.values[THEME_STORAGE_KEY]).toBe('light');
    expect(readStoredTheme()).toBe('light');
    expect(getStoredThemeSnapshot()).toBe('light');

    storage.values[THEME_STORAGE_KEY] = 'invalid';
    expect(readStoredTheme()).toBeNull();
    expect(getStoredThemeSnapshot()).toBe('dark');
    expect(getServerThemeSnapshot()).toBe('dark');
  });

  it('resolves system from prefers-color-scheme: light and falls back to dark', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    expect(resolveTheme('system')).toBe('dark');

    vi.stubGlobal('window', { matchMedia: vi.fn(() => ({ matches: true })) });
    expect(systemPrefersLight()).toBe(true);
    expect(resolveTheme('system')).toBe('light');

    vi.stubGlobal('window', { matchMedia: vi.fn(() => ({ matches: false })) });
    expect(systemPrefersLight()).toBe(false);
    expect(resolveTheme('system')).toBe('dark');

    vi.stubGlobal('window', {});
    expect(systemPrefersLight()).toBe(false);

    vi.stubGlobal('window', {
      matchMedia: () => {
        throw new Error('unsupported');
      },
    });
    expect(systemPrefersLight()).toBe(false);
  });

  it('applies data-theme and theme-color meta and is safe without a DOM', () => {
    const meta = { setAttribute: vi.fn() };
    const targetDocument = {
      documentElement: { dataset: {} as Record<string, string> },
      querySelector: vi.fn(() => meta),
    } as unknown as Document;

    applyTheme('light', targetDocument);
    expect(targetDocument.documentElement.dataset.theme).toBe('light');
    expect(targetDocument.querySelector).toHaveBeenCalledWith('meta[name="theme-color"]');
    expect(meta.setAttribute).toHaveBeenCalledWith('content', THEME_COLORS.light);

    applyTheme('dark', targetDocument);
    expect(targetDocument.documentElement.dataset.theme).toBe('dark');
    expect(meta.setAttribute).toHaveBeenLastCalledWith('content', THEME_COLORS.dark);

    const withoutMeta = {
      documentElement: { dataset: {} as Record<string, string> },
      querySelector: vi.fn(() => null),
    } as unknown as Document;

    expect(() => applyTheme('light', withoutMeta)).not.toThrow();
    expect(() => applyTheme('light', null)).not.toThrow();
    expect(() => applyTheme('light')).not.toThrow();
  });

  it('notifies same-tab subscribers and unsubscribes cleanly', () => {
    const fakeWindow = createFakeWindow();
    vi.stubGlobal('window', fakeWindow);
    const onChange = vi.fn();
    const unsubscribe = subscribeToThemeStorage(onChange);

    notifyThemeStorageChange();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(fakeWindow.dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: THEME_STORAGE_EVENT }),
    );

    const ownStorageEvent = new Event('storage');
    Object.defineProperty(ownStorageEvent, 'key', { value: THEME_STORAGE_KEY });
    fakeWindow.dispatchEvent(ownStorageEvent);
    expect(onChange).toHaveBeenCalledTimes(2);

    const otherStorageEvent = new Event('storage');
    Object.defineProperty(otherStorageEvent, 'key', { value: 'something.else' });
    fakeWindow.dispatchEvent(otherStorageEvent);
    expect(onChange).toHaveBeenCalledTimes(2);

    const clearStorageEvent = new Event('storage');
    Object.defineProperty(clearStorageEvent, 'key', { value: null });
    fakeWindow.dispatchEvent(clearStorageEvent);
    expect(onChange).toHaveBeenCalledTimes(3);

    unsubscribe();
    notifyThemeStorageChange();
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(fakeWindow.removeEventListener).toHaveBeenCalledWith('storage', expect.any(Function));
    expect(fakeWindow.removeEventListener).toHaveBeenCalledWith(
      THEME_STORAGE_EVENT,
      expect.any(Function),
    );
  });
});
