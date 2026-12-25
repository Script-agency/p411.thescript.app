export const THEME_STORAGE_KEY = 'authority.theme';
export const THEME_STORAGE_EVENT = 'authority.theme-change';

export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

export const DEFAULT_THEME: ThemePreference = 'dark';

export const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'dark', label: 'Тёмная' },
  { value: 'light', label: 'Светлая' },
  { value: 'system', label: 'Системная' },
];

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: '#090b10',
  light: '#f3f5f9',
};

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultThemeStorage(): ThemeStorage | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }

    return window.localStorage;
  } catch {
    return null;
  }
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'dark' || value === 'light' || value === 'system';
}

export function parseThemePreference(value: unknown): ThemePreference | null {
  return isThemePreference(value) ? value : null;
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return parseThemePreference(value) ?? DEFAULT_THEME;
}

export function readStoredTheme(
  storage: ThemeStorage | null = getDefaultThemeStorage(),
): ThemePreference | null {
  if (!storage) {
    return null;
  }

  try {
    return parseThemePreference(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredTheme(
  preference: ThemePreference,
  storage: ThemeStorage | null = getDefaultThemeStorage(),
): boolean {
  if (!storage || !isThemePreference(preference)) {
    return false;
  }

  try {
    storage.setItem(THEME_STORAGE_KEY, preference);
    return true;
  } catch {
    // Storage can be unavailable in private mode or blocked by the browser.
    return false;
  }
}

export function systemPrefersLight(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }

    return window.matchMedia('(prefers-color-scheme: light)').matches;
  } catch {
    return false;
  }
}

export function resolveTheme(
  preference: ThemePreference,
  prefersLight: boolean = systemPrefersLight(),
): ResolvedTheme {
  if (preference === 'system') {
    return prefersLight ? 'light' : 'dark';
  }

  return preference === 'light' ? 'light' : 'dark';
}

export function applyTheme(
  resolvedTheme: ResolvedTheme,
  targetDocument: Document | null = typeof document === 'undefined' ? null : document,
): void {
  if (!targetDocument) {
    return;
  }

  const root = targetDocument.documentElement;

  if (root) {
    root.dataset.theme = resolvedTheme;
  }

  const meta = targetDocument.querySelector('meta[name="theme-color"]');

  if (meta) {
    meta.setAttribute('content', THEME_COLORS[resolvedTheme] ?? THEME_COLORS.dark);
  }
}

export function notifyThemeStorageChange(): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    window.dispatchEvent(new Event(THEME_STORAGE_EVENT));
  } catch {
    // Custom events can be unavailable in restricted environments.
  }
}

export function subscribeToThemeStorage(onChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  function handleStorage(event: StorageEvent): void {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      onChange();
    }
  }

  window.addEventListener('storage', handleStorage);
  window.addEventListener(THEME_STORAGE_EVENT, onChange);

  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(THEME_STORAGE_EVENT, onChange);
  };
}

export function getStoredThemeSnapshot(): ThemePreference {
  return readStoredTheme() ?? DEFAULT_THEME;
}

export function getServerThemeSnapshot(): ThemePreference {
  return DEFAULT_THEME;
}
