import React, { useState, useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator, BottomTabBar } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar, ActivityIndicator, View, StyleSheet, Platform, Linking, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import SailingScreen from './src/screens/SailingScreenEnhanced';
import RouteScreen from './src/screens/RouteScreenEnhanced';
import PolarScreen from './src/screens/PolarScreen';
import WeatherMonitorScreen from './src/screens/WeatherMonitorScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import PassageScreen from './src/screens/PassageScreen';
import AppStatusBar from './src/components/AppStatusBar';
import { installAlertReporting, installGlobalErrorHandlers, reportError } from './src/services/statusBus';
import { getPassageLogger } from './src/services/passageLogger';
import { installOperationLog } from './src/services/operationLog';
import { installButtonTips } from './src/services/buttonTips';
import LoginScreen from './src/screens/LoginScreen';
import { DisclaimerScreen } from './src/components/Disclaimer';
import { isDisclaimerAccepted } from './src/services/disclaimerStore';
import RegisterScreen from './src/screens/RegisterScreen';
import { ForgotPasswordScreen, ResetPasswordScreen } from './src/screens/PasswordResetScreens';
import { parseResetToken } from './src/services/passwordReset';
import { initializeWindyService } from './src/services/windyService';
import { configureForegroundNotifications } from './src/services/pushNotifications';

// Show weather alerts as banners with sound even while the app is open
configureForegroundNotifications();

// Errors nobody handled still show in the status bar (v3.0 #6)
installGlobalErrorHandlers();
installAlertReporting(Alert);
// Operation log (v3.1 #12): writes actions to Sailing_AI_Run.log when turned on in Settings
installOperationLog();
// Hover tips on buttons (v3.1 #4, web)
installButtonTips();

const WINDY_API_KEY_STORAGE = 'windy_api_key';

const Tab = createBottomTabNavigator();

type AuthView = 'login' | 'register' | 'forgot' | 'reset';

/**
 * Sign-in screens. `resetToken` comes from a password reset link; it opens the reset screen
 * even when someone is signed in, because resetting signs in with the new password.
 */
function AuthNavigator({ resetToken, onResetDone }: { resetToken: string | null; onResetDone: () => void }) {
  const [view, setView] = useState<AuthView>(resetToken ? 'reset' : 'login');
  useEffect(() => {
    if (resetToken) setView('reset');
  }, [resetToken]);

  const toLogin = () => {
    onResetDone();
    setView('login');
  };
  const toForgot = () => {
    onResetDone();
    setView('forgot');
  };

  switch (view) {
    case 'register':
      return <RegisterScreen onNavigateToLogin={toLogin} />;
    case 'forgot':
      return <ForgotPasswordScreen onBackToLogin={toLogin} onHaveCode={() => setView('reset')} />;
    case 'reset':
      return (
        <ResetPasswordScreen
          key={resetToken ?? 'code'}
          initialToken={resetToken}
          onRequestNewLink={toForgot}
          onCancel={toLogin}
        />
      );
    default:
      return <LoginScreen onNavigateToRegister={() => setView('register')} onForgotPassword={toForgot} />;
  }
}

/**
 * Reads a password reset token from the address the app was opened with: the web page URL
 * (`/?reset=...`), or a link opened in the phone app. On web the token is removed from the
 * address bar and history so it isn't left behind or shared by accident.
 */
function useResetLink(): [string | null, () => void] {
  const [token, setToken] = useState<string | null>(() => {
    // `window` exists only on web (the project's TypeScript config has no DOM types)
    const win = (globalThis as any).window;
    if (Platform.OS !== 'web' || !win?.location) return null;
    const found = parseResetToken(win.location.href);
    if (found && win.history?.replaceState) {
      const url = new URL(win.location.href);
      url.searchParams.delete('reset');
      win.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    return found;
  });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    Linking.getInitialURL()
      .then((url) => {
        const found = parseResetToken(url);
        if (found) setToken(found);
      })
      .catch(() => undefined);
    const sub = Linking.addEventListener('url', ({ url }) => {
      const found = parseResetToken(url);
      if (found) setToken(found);
    });
    return () => sub.remove();
  }, []);

  return [token, () => setToken(null)];
}

function MainNavigator() {
  return (
    <Tab.Navigator
      // The status bar sits just above the window tabs on every screen (v3.0 #6)
      tabBar={(props) => (
        <View>
          <AppStatusBar />
          <BottomTabBar {...props} />
        </View>
      )}
      screenOptions={{
        tabBarActiveTintColor: '#0066CC',
        tabBarInactiveTintColor: '#666',
        headerStyle: {
          backgroundColor: '#0066CC',
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Tab.Screen
        name="Sailing"
        component={SailingScreen}
        options={{
          title: 'Sailing AI',
          tabBarLabel: 'Sailing',
        }}
      />
      <Tab.Screen
        name="Passage"
        component={PassageScreen}
        options={{
          title: 'Passage',
          tabBarLabel: 'Passage',
        }}
      />
      <Tab.Screen
        name="Route"
        component={RouteScreen}
        options={{
          title: 'Route Management',
          tabBarLabel: 'Route',
        }}
      />
      <Tab.Screen
        name="Polar"
        component={PolarScreen}
        options={{
          title: 'Sailing Polar Configuration',
          tabBarLabel: 'Polar',
        }}
      />
      <Tab.Screen
        name="Weather"
        component={WeatherMonitorScreen}
        options={{
          title: 'Monitor Agent',
          tabBarLabel: 'Monitor Agent',
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          tabBarLabel: 'Profile',
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          title: 'Settings',
          tabBarLabel: 'Settings',
        }}
      />
    </Tab.Navigator>
  );
}

function AppContent() {
  const { isAuthenticated, isLoading, token } = useAuth();
  const [resetToken, clearResetToken] = useResetLink();
  // The session the reset link was opened in: a new session means the reset (or a sign-in) finished
  const [resetOpenedWith, setResetOpenedWith] = useState<string | null | undefined>(undefined);
  // Safety disclaimer must be accepted once on each device before the app is used (null = checking)
  const [disclaimerAccepted, setDisclaimerAccepted] = useState<boolean | null>(null);

  useEffect(() => {
    isDisclaimerAccepted().then(setDisclaimerAccepted, () => setDisclaimerAccepted(false));
  }, []);

  useEffect(() => {
    if (!resetToken || isLoading) return;
    if (resetOpenedWith === undefined) setResetOpenedWith(token);
    else if (token && token !== resetOpenedWith) {
      clearResetToken();
      setResetOpenedWith(undefined);
    }
  }, [resetToken, isLoading, token, resetOpenedWith]);

  // Load saved Windy API key on app start
  useEffect(() => {
    const loadWindyApiKey = async () => {
      try {
        const storedApiKey = await AsyncStorage.getItem(WINDY_API_KEY_STORAGE);
        if (storedApiKey) {
          initializeWindyService(storedApiKey);
          console.log('Windy API key loaded from storage');
        }
      } catch (err) {
        reportError('Windy API key', err);
      }
    };

    loadWindyApiKey();
    // Resume Passage Auto Logging after a restart if a passage was being logged
    getPassageLogger().restore();
  }, []);

  if (isLoading || disclaimerAccepted === null) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#0066CC" />
      </View>
    );
  }

  if (!disclaimerAccepted) return <DisclaimerScreen onAccepted={() => setDisclaimerAccepted(true)} />;

  const resetPending = !!resetToken && (resetOpenedWith === undefined || token === resetOpenedWith);
  if (isAuthenticated && !resetPending) return <MainNavigator />;
  return (
    <AuthNavigator
      resetToken={resetPending ? resetToken : null}
      onResetDone={() => {
        clearResetToken();
        setResetOpenedWith(undefined);
      }}
    />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <AuthProvider>
        <NavigationContainer>
          <AppContent />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
  },
});
