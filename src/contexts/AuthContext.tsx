// Authentication Context for Sailing AI
// Manages user authentication state across the application

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, setAuthToken } from '../services/backendApi';
import { registerForPushNotifications, unregisterPushNotifications } from '../services/pushRegistration';
import { getWeatherMonitoringService } from '../services/weatherMonitoringService';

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
  /** Signed in with a local demo account: features that need the server (weather monitoring) are off. */
  isDemo: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_URL = API_BASE_URL;

// Demo mode - allows login without the backend. Off unless EXPO_PUBLIC_DEMO_MODE=true,
// because demo accounts cannot use server features such as weather monitoring.
export const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';
const DEMO_TOKEN_PREFIX = 'demo-token-';
const DEMO_USER = {
  id: 'demo-user-001',
  email: 'demo@sailing.ai',
  name: 'Demo Sailor',
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const isDemo = !!token && token.startsWith(DEMO_TOKEN_PREFIX);

  // Share the token with backend services and register this device for alerts.
  useEffect(() => {
    if (!token || token.startsWith(DEMO_TOKEN_PREFIX)) {
      setAuthToken(null);
      return;
    }
    setAuthToken(token);
    registerForPushNotifications().then((result) => {
      if (!result.registered) console.log('Push notifications not registered:', result.reason);
    });
    // Resume app check-ins for a passage that was being monitored before the app restarted.
    getWeatherMonitoringService().resume().catch(() => undefined);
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

      if (storedToken && storedUser) {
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

      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Login failed');
      }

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

      const response = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name, email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Registration failed');
      }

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
      // The server keeps monitoring an active passage after sign-out (it does not need the app);
      // this device just stops checking in and stops receiving this account's push alerts.
      getWeatherMonitoringService().detach();
      await unregisterPushNotifications();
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
        isDemo,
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
