import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { User, Profile, Subscription } from '../types/index.ts';

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  subscription: Subscription | null;
  unreadNotifications: number;
  token: string | null;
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

  const apiFetch = useCallback(
    async <T = unknown>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setToken(null);
        setUser(null);
        setProfile(null);
        setSubscription(null);
        setUnreadNotifications(0);
      }
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
      }
      return data as T;
    },
    [token]
  );

  const loadMeWithToken = useCallback(async (activeToken: string) => {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        setToken(null);
        setUser(null);
        setProfile(null);
        setSubscription(null);
        setUnreadNotifications(0);
      }
      return;
    }
    const data = (await res.json()) as {
      user: User;
      profile: Profile;
      subscription: Subscription;
      unreadNotifications: number;
    };
    setUser(data.user);
    setProfile(data.profile);
    setSubscription(data.subscription);
    setUnreadNotifications(data.unreadNotifications || 0);
  }, []);

  const setSession = useCallback(
    async (newToken: string, newUser: User) => {
      setToken(newToken);
      setUser(newUser);
      await loadMeWithToken(newToken);
    },
    [loadMeWithToken]
  );

  const updateToken = useCallback((newToken: string) => {
    setToken(newToken);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!token) return;
    await loadMeWithToken(token);
  }, [token, loadMeWithToken]);

  const logout = useCallback(async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setProfile(null);
    setSubscription(null);
    setUnreadNotifications(0);
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        subscription,
        unreadNotifications,
        token,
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
