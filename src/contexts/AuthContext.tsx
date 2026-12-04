// Authentication Context for Sailing AI
// Manages user authentication state across the application

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAuthToken, clearAuthToken } from '../services/notificationApi';

interface User {
  id: string;
  email: string;
  name: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';

// Demo mode: accepts any credentials and logs in locally, without the backend.
// Off by default. Turn it on only for UI testing without a backend, by building with
// EXPO_PUBLIC_DEMO_MODE=true. In demo mode nothing is saved to the backend and no
// push/SMS/WhatsApp weather alerts are sent (the backend doesn't accept demo tokens).
const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';
const DEMO_TOKEN_PREFIX = 'demo-token-';
const DEMO_USER = {
  id: 'demo-user-001',
  email: 'demo@sailing.ai',
  name: 'Demo Sailor',
};

/**
 * POSTs JSON to the backend and returns the parsed reply. Every failure becomes an
 * Error whose message can be shown to the user as is:
 *  - the backend can't be reached (not running, wrong address, offline),
 *  - the backend answers with something that isn't JSON (e.g. a proxy error page),
 *  - the backend answers with an error, using its `error` message.
 */
export async function postToBackend<T>(path: string, body: unknown, fallbackError: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      `Cannot reach the server at ${API_URL}. Check that the backend is running and try again.`
    );
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    // Not JSON: handled below
  }

  if (!response.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (data && Array.isArray(data.errors) && data.errors[0]?.msg) ||
      `${fallbackError} (server error ${response.status}).`;
    throw new Error(message);
  }

  if (!data) {
    throw new Error(`${fallbackError}: the server sent an unexpected reply.`);
  }
  return data as T;
}

interface AuthResponse {
  token: string;
  user: User;
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Share the backend token with the notification API (weather alerts, push, SMS, WhatsApp).
  // Runs on login, register, restore from storage and logout. Demo tokens are not
  // valid on the backend, so they are not shared.
  useEffect(() => {
    if (token && !token.startsWith(DEMO_TOKEN_PREFIX)) {
      setAuthToken(token);
    } else {
      clearAuthToken();
    }
  }, [token]);

  // Load stored auth data on mount
  useEffect(() => {
    const loadingTimeout = setTimeout(() => {
      setIsLoading(false);
    }, 4000);

    loadStoredAuth();

    return () => {
      clearTimeout(loadingTimeout);
    };
  }, []);

  const loadStoredAuth = async () => {
    try {
      const storedToken = await AsyncStorage.getItem('authToken');
      const storedUser = await AsyncStorage.getItem('user');

      if (storedToken && storedUser && storedToken.startsWith(DEMO_TOKEN_PREFIX) && !DEMO_MODE) {
        // Session from an earlier demo-mode build: not valid on the backend, so sign out
        await AsyncStorage.multiRemove(['authToken', 'user']);
      } else if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
      }
    } catch (error) {
      console.error('Failed to load stored auth:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    try {
      // Demo mode - accept any credentials for testing
      if (DEMO_MODE) {
        const demoToken = DEMO_TOKEN_PREFIX + Date.now();
        const demoUser = {
          ...DEMO_USER,
          email: email || DEMO_USER.email,
          name: email.split('@')[0] || DEMO_USER.name,
        };

        await AsyncStorage.setItem('authToken', demoToken);
        await AsyncStorage.setItem('user', JSON.stringify(demoUser));

        setToken(demoToken);
        setUser(demoUser);
        return;
      }

      const data = await postToBackend<AuthResponse>(
        '/auth/login',
        { email, password },
        'Login failed'
      );

      // Store auth data
      await AsyncStorage.setItem('authToken', data.token);
      await AsyncStorage.setItem('user', JSON.stringify(data.user));

      setToken(data.token);
      setUser(data.user);
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    }
  };

  const register = async (name: string, email: string, password: string) => {
    try {
      // Demo mode - accept any credentials for testing
      if (DEMO_MODE) {
        const demoToken = DEMO_TOKEN_PREFIX + Date.now();
        const demoUser = {
          id: 'demo-user-' + Date.now(),
          email: email,
          name: name,
        };

        await AsyncStorage.setItem('authToken', demoToken);
        await AsyncStorage.setItem('user', JSON.stringify(demoUser));

        setToken(demoToken);
        setUser(demoUser);
        return;
      }

      const data = await postToBackend<AuthResponse>(
        '/auth/register',
        { name, email, password },
        'Registration failed'
      );

      // Store auth data
      await AsyncStorage.setItem('authToken', data.token);
      await AsyncStorage.setItem('user', JSON.stringify(data.user));

      setToken(data.token);
      setUser(data.user);
    } catch (error) {
      console.error('Registration error:', error);
      throw error;
    }
  };

  const logout = async () => {
    try {
      await AsyncStorage.removeItem('authToken');
      await AsyncStorage.removeItem('user');
      setToken(null);
      setUser(null);
    } catch (error) {
      console.error('Logout error:', error);
      throw error;
    }
  };

  const updateUser = (updatedUser: User) => {
    setUser(updatedUser);
    AsyncStorage.setItem('user', JSON.stringify(updatedUser));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: !!token && !!user,
        login,
        register,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
