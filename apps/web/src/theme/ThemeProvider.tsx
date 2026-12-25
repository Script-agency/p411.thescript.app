import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { ApiError, updateProfile } from '../api';
import { useAuth } from '../auth/AuthContext';
import { useMediaQuery } from '../entries/useMediaQuery';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  getServerThemeSnapshot,
  getStoredThemeSnapshot,
  normalizeThemePreference,
  notifyThemeStorageChange,
  parseThemePreference,
  readStoredTheme,
  resolveTheme,
  subscribeToThemeStorage,
  writeStoredTheme,
  type ResolvedTheme,
  type ThemePreference,
} from './theme';

interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (preference: ThemePreference) => Promise<void>;
  saving: boolean;
  error: string | null;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function themeSaveErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Сессия истекла. Войдите снова, чтобы сохранить тему.';
    }

    if (error.status === 404) {
      return 'Профиль не найден. Изменение темы отменено.';
    }

    return 'Не удалось сохранить тему в профиле. Изменение отменено.';
  }

  return 'Не удалось сохранить тему. Проверьте соединение — изменение отменено.';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user, status: authStatus, updateUser } = useAuth();
  const storedPreference = useSyncExternalStore(
    subscribeToThemeStorage,
    getStoredThemeSnapshot,
    getServerThemeSnapshot,
  );
  const systemPrefersLight = useMediaQuery('(prefers-color-scheme: light)');
  const [optimisticPreference, setOptimisticPreference] = useState<ThemePreference | null>(null);
  const [fallbackPreference, setFallbackPreference] = useState<ThemePreference | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const profilePreference =
    authStatus === 'authenticated' && user ? normalizeThemePreference(user.theme) : null;
  const preference =
    optimisticPreference ?? profilePreference ?? fallbackPreference ?? storedPreference;
  const resolvedTheme = resolveTheme(preference, systemPrefersLight);

  useIsomorphicLayoutEffect(() => {
    applyTheme(resolvedTheme);
  }, [resolvedTheme]);

  // Once the profile is loaded it is authoritative: keep localStorage in sync for
  // anonymous mode, the pre-paint script and other tabs.
  useEffect(() => {
    if (!profilePreference) {
      return;
    }

    if (readStoredTheme() === profilePreference) {
      return;
    }

    writeStoredTheme(profilePreference);
    notifyThemeStorageChange();
  }, [profilePreference]);

  // Keep authenticated tabs in sync when another tab changes the theme.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !user) {
      return;
    }

    const currentUser = user;

    function handleStorage(event: StorageEvent): void {
      if (event.key !== THEME_STORAGE_KEY) {
        return;
      }

      const nextPreference = parseThemePreference(event.newValue);

      if (nextPreference && nextPreference !== currentUser.theme) {
        updateUser({ ...currentUser, theme: nextPreference });
      }
    }

    window.addEventListener('storage', handleStorage);

    return () => window.removeEventListener('storage', handleStorage);
  }, [authStatus, user, updateUser]);

  async function setPreference(nextValue: ThemePreference): Promise<void> {
    const nextPreference = parseThemePreference(nextValue);

    if (!nextPreference || savingRef.current) {
      return;
    }

    const previousPreference = preference;

    if (nextPreference === previousPreference) {
      setError(null);
      return;
    }

    const authenticated = authStatus === 'authenticated' && user !== null;

    setError(null);
    const stored = writeStoredTheme(nextPreference);
    notifyThemeStorageChange();

    if (!authenticated) {
      // If storage is blocked (private mode, strict settings), keep the choice
      // for this page session instead of silently reverting the select.
      setFallbackPreference(stored ? null : nextPreference);
      return;
    }

    setOptimisticPreference(nextPreference);
    setSaving(true);
    savingRef.current = true;

    try {
      const updatedUser = await updateProfile({ theme: nextPreference });
      const updatedPreference = parseThemePreference(updatedUser.theme) ?? nextPreference;
      const normalizedUser = { ...updatedUser, theme: updatedPreference };

      updateUser(normalizedUser);

      if (readStoredTheme() !== updatedPreference) {
        writeStoredTheme(updatedPreference);
        notifyThemeStorageChange();
      }

      setOptimisticPreference(null);
    } catch (requestError) {
      setOptimisticPreference(null);
      writeStoredTheme(previousPreference);
      notifyThemeStorageChange();
      setError(themeSaveErrorMessage(requestError));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, setPreference, saving, error }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }

  return context;
}
