'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiClient,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
  subscribeUnauthorized,
} from './api-client';
import type { LoginInput, RegisterInput, User } from './types';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

// Manage user session state across the Next.js app and hydrate from localStorage on load.
export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const hydrateSession = useCallback(async () => {
    const storedToken = getStoredToken();
    if (!storedToken) {
      setToken(null);
      setUser(null);
      setIsLoading(false);
      return;
    }

    setToken(storedToken);
    try {
      const response = await apiClient.auth.me();
      setUser(response.user);
    } catch {
      clearStoredToken();
      setToken(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateSession();

    // Clear React state whenever any authenticated API call returns 401 Unauthorized.
    const unsubscribe = subscribeUnauthorized(() => {
      setToken(null);
      setUser(null);
    });

    return unsubscribe;
  }, [hydrateSession]);

  const login = useCallback(async (input: LoginInput): Promise<User> => {
    const response = await apiClient.auth.login(input);
    setStoredToken(response.accessToken);
    setToken(response.accessToken);
    setUser(response.user);
    return response.user;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<User> => {
    const response = await apiClient.auth.register(input);
    setStoredToken(response.accessToken);
    setToken(response.accessToken);
    setUser(response.user);
    return response.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      if (getStoredToken()) {
        await apiClient.auth.logout();
      }
    } catch {
      // Proceed with local session clearing even if token was already expired or offline.
    } finally {
      clearStoredToken();
      setToken(null);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<void> => {
    if (!getStoredToken()) {
      setToken(null);
      setUser(null);
      return;
    }
    const response = await apiClient.auth.me();
    setUser(response.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, token, isLoading, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Read the active authentication session and helper actions inside client components.
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return context;
}
