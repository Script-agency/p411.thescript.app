import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import {
  clearAccessToken,
  login as loginRequest,
  logout as logoutRequest,
  logoutAll as logoutAllRequest,
  refreshSession,
  subscribeToSessionExpired,
  type AuthUser,
} from '../api';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  clearSession: () => void;
  updateUser: (user: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  useEffect(() => {
    let active = true;

    void refreshSession().then((response) => {
      if (!active) {
        return;
      }

      if (response) {
        setUser(response.user);
        setStatus('authenticated');
        return;
      }

      setUser(null);
      setStatus('anonymous');
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      subscribeToSessionExpired(() => {
        setUser(null);
        setStatus('anonymous');
      }),
    [],
  );

  useEffect(() => {
    const preference = user?.theme ?? 'system';
    const media = window.matchMedia('(prefers-color-scheme: light)');

    const applyTheme = (): void => {
      const resolved = preference === 'system' ? (media.matches ? 'light' : 'dark') : preference;
      document.documentElement.dataset.theme = resolved;
    };

    applyTheme();

    if (preference === 'system') {
      media.addEventListener('change', applyTheme);
      return () => media.removeEventListener('change', applyTheme);
    }

    return undefined;
  }, [user?.theme]);

  async function login(email: string, password: string): Promise<void> {
    const response = await loginRequest(email, password);
    setUser(response.user);
    setStatus('authenticated');
  }

  async function logout(): Promise<void> {
    await logoutRequest();
    setUser(null);
    setStatus('anonymous');
  }

  async function logoutAll(): Promise<void> {
    await logoutAllRequest();
    setUser(null);
    setStatus('anonymous');
  }

  function clearSession(): void {
    clearAccessToken();
    setUser(null);
    setStatus('anonymous');
  }

  function updateUser(updatedUser: AuthUser): void {
    setUser(updatedUser);
  }

  return (
    <AuthContext.Provider
      value={{ user, status, login, logout, logoutAll, clearSession, updateUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
