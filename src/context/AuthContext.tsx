import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { User, Profile, Subscription } from '../types/index.ts';

export class ApiRequestError extends Error {
  status: number;
  code?: string;
  limitType?: string;
  retryAfterSeconds?: number;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      limitType?: string;
      retryAfterSeconds?: number;
      details?: Record<string, unknown>;
    }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = options.status;
    this.code = options.code;
    this.limitType = options.limitType;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.details = options.details;
  }
}

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  subscription: Subscription | null;
  unreadNotifications: number;
  token: string | null;
  authLoading: boolean;
  darkMode: boolean;
  toggleDarkMode: () => void;
  setSession: (token: string, user: User) => Promise<void>;
  updateToken: (newToken: string) => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const clearSessionState = useCallback(() => {
    setToken(null);
    setUser(null);
    setProfile(null);
    setSubscription(null);
    setUnreadNotifications(0);
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (!headers.has('X-Requested-With')) {
        headers.set('X-Requested-With', 'StudyPilot');
      }
      if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      let parseFailed = false;
      if (rawText) {
        try {
          data = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          data = {};
          parseFailed = true;
        }
      }
      if (res.status === 401) {
        clearSessionState();
      }
      if (res.ok && parseFailed && url.startsWith('/api/')) {
        throw new ApiRequestError('Unexpected server response format. Please refresh and try again.', {
          status: res.status || 502,
        });
      }
      if (!res.ok) {
        const plainFallback =
          !data.error && rawText && !rawText.trim().startsWith('<')
            ? rawText.trim().slice(0, 180)
            : '';
        const headerRetryAfter = Number(res.headers.get('retry-after'));
        const bodyRetryAfter = typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined;
        const retryAfterSeconds =
          bodyRetryAfter ?? (Number.isFinite(headerRetryAfter) && headerRetryAfter > 0 ? headerRetryAfter : undefined);

        throw new ApiRequestError(
          (typeof data.error === 'string' && data.error) ||
            plainFallback ||
            `Request failed (${res.status})`,
          {
            status: res.status,
            code: typeof data.code === 'string' ? data.code : undefined,
            limitType: typeof data.limitType === 'string' ? data.limitType : undefined,
            retryAfterSeconds,
            details:
              data.details && typeof data.details === 'object'
                ? (data.details as Record<string, unknown>)
                : undefined,
          }
        );
      }
      return data as T;
    },
    [token, clearSessionState]
  );

  const loadMe = useCallback(
    async (explicitToken?: string | null) => {
      try {
        const headers: Record<string, string> = { 'X-Requested-With': 'StudyPilot' };
        if (explicitToken) {
          headers.Authorization = `Bearer ${explicitToken}`;
        }
        const res = await fetch('/api/auth/me', {
          headers,
          credentials: 'same-origin',
        });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            clearSessionState();
          }
          return;
        }
        const data = (await res.json()) as {
          token?: string;
          user: User;
          profile: Profile;
          subscription: Subscription;
          unreadNotifications: number;
        };
        if (data.token) {
          setToken(data.token);
        }
        setUser(data.user);
        setProfile(data.profile);
        setSubscription(data.subscription);
        setUnreadNotifications(data.unreadNotifications || 0);
      } catch {
        // Keep existing state on transient network failure
      }
    },
    [clearSessionState]
  );

  useEffect(() => {
    void loadMe().finally(() => setAuthLoading(false));
  }, [loadMe]);

  const setSession = useCallback(
    async (newToken: string, newUser: User) => {
      setToken(newToken);
      setUser(newUser);
      await loadMe(newToken);
    },
    [loadMe]
  );

  const updateToken = useCallback((newToken: string) => {
    setToken(newToken);
  }, []);

  const refreshMe = useCallback(async () => {
    await loadMe(token);
  }, [token, loadMe]);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'StudyPilot',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }).catch(() => {});
    clearSessionState();
  }, [token, clearSessionState]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        subscription,
        unreadNotifications,
        token,
        authLoading,
        darkMode,
        toggleDarkMode,
        setSession,
        updateToken,
        refreshMe,
        logout,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
