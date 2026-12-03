// Weather Monitor Screen
// Starts and stops server-side weather monitoring for the active route and shows its status.
// The monitoring agent runs on the Sailing AI server, so it keeps working when the app is closed.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import {
  ClientState,
  getWeatherMonitoringService,
  MonitoringSettings,
  PositionReport,
  WeatherAlert,
} from '../services/weatherMonitoringService';
import { BackendError } from '../services/backendApi';
import { useAuth } from '../contexts/AuthContext';
import { Route } from '../types/sailing';
import { ARRIVAL_TIME_WINDOW_STORAGE, STORM_HANDLING_CONFIG_STORAGE } from './SettingsScreen';

// Editable form values (kept as text so decimals can be typed).
interface FormState {
  intervalHours: string;
  forecastDays: string;
  maxWindSpeed: string;
  maxWaveHeight: string;
  avoidStorms: boolean;
  ensureDaytimeArrival: boolean;
  passageUpdates: boolean;
  notifyViaPush: boolean;
  notifyViaSMS: boolean;
  phoneNumber: string;
}

const DEFAULT_FORM: FormState = {
  intervalHours: '6',
  forecastDays: '3',
  maxWindSpeed: '25',
  maxWaveHeight: '3',
  avoidStorms: true,
  ensureDaytimeArrival: true,
  passageUpdates: true,
  notifyViaPush: true,
  notifyViaSMS: false,
  phoneNumber: '',
};

const MS_TO_KNOTS = 1.94384;

function formatTime(date: Date | null | undefined): string {
  return date ? date.toLocaleString() : '—';
}

function errorMessage(error: unknown): string {
  if (error instanceof BackendError && Array.isArray(error.details) && error.details.length > 0) {
    return `${error.message}:\n• ${error.details.join('\n• ')}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export default function WeatherMonitorScreen() {
  const { isDemo } = useAuth();
  const service = getWeatherMonitoringService();

  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [checkInIntervalMinutes, setCheckInIntervalMinutes] = useState<number | null>(null);
  const [clientState, setClientState] = useState<ClientState>(service.getState());
  const [alerts, setAlerts] = useState<WeatherAlert[]>(service.getAlerts());
  const [activeRoute, setActiveRoute] = useState<Route | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const monitor = clientState.monitor;
  const isMonitoring = monitor?.status === 'active';

  useEffect(
    () =>
      service.subscribe((state) => {
        setClientState(state);
        setAlerts(service.getAlerts());
      }),
    [service]
  );

  const loadProfile = useCallback(async () => {
    if (isDemo) return;
    try {
      const profile = await service.getProfile();
      const s = profile.settings;
      setForm({
        intervalHours: String(s.intervalHours),
        forecastDays: String(s.forecastDays),
        maxWindSpeed: String(s.maxWindSpeed),
        maxWaveHeight: String(s.maxWaveHeight),
        avoidStorms: s.avoidStorms,
        ensureDaytimeArrival: s.ensureDaytimeArrival,
        passageUpdates: s.passageUpdates,
        notifyViaPush: profile.notificationPreferences.push,
        notifyViaSMS: profile.notificationPreferences.sms,
        phoneNumber: profile.phoneNumber,
      });
      setCheckInIntervalMinutes(s.checkInIntervalMinutes);
      setLoadError(null);
      await service.refresh();
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, [isDemo, service]);

  useEffect(() => {
    loadProfile();
    loadActiveRoute();
  }, [loadProfile]);

  const loadActiveRoute = async (): Promise<Route | null> => {
    try {
      const stored = await AsyncStorage.getItem('activeRoute');
      const route = stored ? (JSON.parse(stored) as Route) : null;
      setActiveRoute(route);
      return route;
    } catch (err) {
      console.error('Failed to load active route:', err);
      return null;
    }
  };

  const readPosition = async (): Promise<PositionReport | null> => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const { latitude, longitude, speed, heading } = location.coords;
    return {
      latitude,
      longitude,
      sogKnots: speed !== null && speed >= 0 ? Math.round(speed * MS_TO_KNOTS * 10) / 10 : undefined,
      cogDegrees: heading !== null && heading >= 0 ? heading : undefined,
    };
  };

  const settingsFromForm = async (): Promise<Partial<MonitoringSettings>> => {
    const settings: Partial<MonitoringSettings> = {
      intervalHours: Number(form.intervalHours),
      forecastDays: Number(form.forecastDays),
      maxWindSpeed: Number(form.maxWindSpeed),
      maxWaveHeight: Number(form.maxWaveHeight),
      avoidStorms: form.avoidStorms,
      ensureDaytimeArrival: form.ensureDaytimeArrival,
      passageUpdates: form.passageUpdates,
    };
    // Storm equipment is set on the Settings screen; send it so the agent's advice matches the boat.
    try {
      const stored = await AsyncStorage.getItem(STORM_HANDLING_CONFIG_STORAGE);
      if (stored) settings.stormHandling = JSON.parse(stored);
    } catch {
      // Server keeps its current equipment settings.
    }
    return settings;
  };

  const startMonitoring = async () => {
    if (isDemo) {
      Alert.alert(
        'Account Required',
        'Weather monitoring runs on the Sailing AI server and needs a registered account. Sign out and register to use it.'
      );
      return;
    }
    const route = await loadActiveRoute();
    if (!route || !route.waypoints?.length) {
      Alert.alert(
        'No Active Route',
        'Please export a route from the Sailing tab first.\n\n1. Go to Sailing tab\n2. Plan a route\n3. Click "Export to Route Tab"'
      );
      return;
    }
    if (form.notifyViaSMS && !form.phoneNumber.trim()) {
      Alert.alert('Phone Number Needed', 'Enter a phone number for SMS alerts, or turn SMS off.');
      return;
    }

    setBusy(true);
    try {
      const position = await readPosition();
      if (!position) {
        Alert.alert('No GPS Position', 'Unable to determine your position. Please enable location services.');
        return;
      }
      const profile = await service.saveProfile({
        settings: await settingsFromForm(),
        notificationPreferences: { push: form.notifyViaPush, sms: form.notifyViaSMS },
        phoneNumber: form.phoneNumber.trim(),
      });
      setCheckInIntervalMinutes(profile.settings.checkInIntervalMinutes);

      const { monitor: started, warnings } = await service.start(route, position);
      Alert.alert(
        'Monitoring Started',
        `The Sailing AI server is now monitoring "${started.routeName}" ` +
          `(${started.waypoints.filter((w) => !w.arrived).length} waypoints to go).\n\n` +
          `Weather is checked every ${started.weatherCheckIntervalHours} h. ` +
          `This app reports your position every ${started.checkInIntervalMinutes} min while it is open.` +
          (warnings.length ? `\n\n⚠️ ${warnings.join('\n⚠️ ')}` : '')
      );
    } catch (error) {
      Alert.alert('Could Not Start Monitoring', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const stopMonitoring = () => {
    Alert.alert('Stop Monitoring?', 'You will no longer receive weather alerts for this passage.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await service.stop();
          } catch (error) {
            Alert.alert('Could Not Stop Monitoring', errorMessage(error));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const checkInNow = async () => {
    setBusy(true);
    try {
      await service.checkInNow();
    } finally {
      setBusy(false);
    }
  };

  const checkWeatherNow = async () => {
    setBusy(true);
    try {
      await service.requestWeatherCheck();
      Alert.alert('Weather Check Requested', 'The server will check the weather along your route within a minute.');
    } catch (error) {
      Alert.alert('Weather Check', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const saveDaylightSetting = async (enabled: boolean) => {
    setForm((prev) => ({ ...prev, ensureDaytimeArrival: enabled }));
    try {
      // Also used by route planning on the Sailing screen.
      await AsyncStorage.setItem(ARRIVAL_TIME_WINDOW_STORAGE, enabled.toString());
    } catch (err) {
      console.error('Failed to save ensure daylight arrival setting:', err);
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical':
        return '#D32F2F';
      case 'high':
        return '#F57C00';
      case 'medium':
        return '#FBC02D';
      case 'low':
        return '#388E3C';
      default:
        return '#757575';
    }
  };

  const getAlertIcon = (type: string) => {
    switch (type) {
      case 'storm':
        return '⛈️';
      case 'high_wind':
        return '💨';
      case 'high_waves':
        return '🌊';
      case 'squall':
        return '🌀';
      case 'daytime_arrival':
        return '🌙';
      case 'storm_handling':
        return '⚓';
      default:
        return '⚠️';
    }
  };

  const numberInput = (key: 'intervalHours' | 'forecastDays' | 'maxWindSpeed' | 'maxWaveHeight', label: string) => (
    <View style={styles.configRow}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, isMonitoring && styles.inputDisabled]}
        value={form[key]}
        onChangeText={(text) => setForm((prev) => ({ ...prev, [key]: text.replace(/[^0-9.]/g, '') }))}
        keyboardType="decimal-pad"
        editable={!isMonitoring && !busy}
      />
    </View>
  );

  const summary = monitor?.summary;

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Weather Monitor</Text>
        <Text style={styles.subtitle}>
          Cloud AI agent monitors the weather condition along your sailing route and send weather alerts for changes
        </Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoTitle}>ℹ️ About AI Weather Monitoring</Text>
        <Text style={styles.infoText}>
          • Runs on the Sailing AI server: keeps monitoring when the app is closed{'\n'}
          • Checks wind, waves, squalls and storms at your position, every waypoint and every 50 nm along the
          remaining route, every {form.intervalHours || '?'} hours for {form.forecastDays || '?'}-day forecasts{'\n'}
          • The app reports your position every {checkInIntervalMinutes ?? '?'} minutes while open (set in
          Profile); you are warned if position reports stop{'\n'}
          • Alerts are sent once, and again only if they get worse
        </Text>
      </View>

      {isDemo && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>
            You are signed in with a demo account. Weather monitoring runs on the Sailing AI server and needs a
            registered account: sign out and register to use it.
          </Text>
        </View>
      )}

      {loadError && !isDemo && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>{loadError}</Text>
          <TouchableOpacity onPress={loadProfile} accessibilityLabel="Retry loading monitoring settings">
            <Text style={styles.linkText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Monitoring Status */}
      <View style={styles.section}>
        <View style={styles.statusRow}>
          <View style={styles.statusInfo}>
            <Text style={styles.sectionTitle}>Enable Monitoring</Text>
            <Text style={styles.statusText}>
              {isMonitoring
                ? '✓ Active on server'
                : monitor?.endReason
                  ? `✕ Inactive (${monitor.endReason})`
                  : '✕ Inactive'}
            </Text>
          </View>
          {busy ? (
            <ActivityIndicator color="#0066CC" />
          ) : (
            <Switch
              value={isMonitoring}
              onValueChange={(on) => (on ? startMonitoring() : stopMonitoring())}
              disabled={isDemo}
              trackColor={{ false: '#DDD', true: '#0066CC' }}
              thumbColor={isMonitoring ? '#0044AA' : '#999'}
            />
          )}
        </View>

        {isMonitoring && monitor ? (
          <>
            <Text style={styles.routeInfo}>Route: {monitor.routeName}</Text>
            {summary && (
              <Text style={styles.statusDetail}>
                {summary.distanceRemainingNm} nm to {summary.destinationName ?? 'destination'}
                {summary.etaAt ? ` · ETA ${formatTime(summary.etaAt)}` : ''} · {summary.speedKnots} kts (
                {summary.speedSource})
              </Text>
            )}
            <Text style={styles.lastCheck}>Last weather check: {formatTime(monitor.lastCheckAt)}</Text>
            <Text style={styles.lastCheck}>Next weather check: {formatTime(monitor.nextCheckAt)}</Text>
            <Text style={styles.lastCheck}>Last position report: {formatTime(monitor.lastCheckInAt)}</Text>
            {monitor.contactLost && (
              <Text style={styles.errorText}>📡 The server lost contact with this app; check in to resume.</Text>
            )}
            {monitor.lastCheckStatus === 'failed' && (
              <Text style={styles.errorText}>⚠️ Last weather check failed: {monitor.lastCheckError}</Text>
            )}
            {monitor.lastCheckStatus === 'partial' && (
              <Text style={styles.errorText}>⚠️ {monitor.lastCheckError}</Text>
            )}
            {clientState.connectionError && (
              <Text style={styles.errorText}>⚠️ {clientState.connectionError}</Text>
            )}
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={styles.secondaryButton}
                onPress={checkInNow}
                disabled={busy}
                accessibilityLabel="Send position to the server now"
              >
                <Text style={styles.secondaryButtonText}>Report Position</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryButton}
                onPress={checkWeatherNow}
                disabled={busy}
                accessibilityLabel="Ask the server to check the weather now"
              >
                <Text style={styles.secondaryButtonText}>Check Weather Now</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : activeRoute ? (
          <Text style={styles.routeInfo}>Route: {activeRoute.name}</Text>
        ) : (
          <Text style={styles.noRouteWarning}>No route loaded. Export a route from the Sailing tab first.</Text>
        )}
      </View>

      {/* Configuration Panel */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Configuration</Text>
        {isMonitoring && <Text style={styles.hintText}>Stop monitoring to change these settings.</Text>}

        {numberInput('intervalHours', 'Weather Check Interval (hours)')}
        {numberInput('forecastDays', 'Forecast Duration (days)')}
        {numberInput('maxWindSpeed', 'Max Wind Speed (knots)')}
        {numberInput('maxWaveHeight', 'Max Wave Height (meters)')}

        <View style={styles.configRow}>
          <Text style={styles.label}>Position Report Interval</Text>
          <Text style={styles.valueText}>{checkInIntervalMinutes ?? '—'} min (set in Profile)</Text>
        </View>

        <View style={styles.toggleRow}>
          <Text style={styles.label}>Avoid Storms</Text>
          <Switch
            value={form.avoidStorms}
            onValueChange={(value) => setForm((prev) => ({ ...prev, avoidStorms: value }))}
            disabled={isMonitoring || busy}
          />
        </View>

        <View style={styles.toggleRow}>
          <Text style={styles.label}>Ensure Daylight Arrival</Text>
          <Switch value={form.ensureDaytimeArrival} onValueChange={saveDaylightSetting} disabled={isMonitoring || busy} />
        </View>
        {form.ensureDaytimeArrival && (
          <Text style={styles.hintText}>
            Alerts if your estimated arrival at the final waypoint is not between sunrise + 30 min and sunset − 30
            min there, using your actual speed.
          </Text>
        )}

        <View style={styles.toggleRow}>
          <Text style={styles.label}>Passage Update After Each Check</Text>
          <Switch
            value={form.passageUpdates}
            onValueChange={(value) => setForm((prev) => ({ ...prev, passageUpdates: value }))}
            disabled={isMonitoring || busy}
          />
        </View>
      </View>

      {/* Notification Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Notifications</Text>

        <View style={styles.toggleRow}>
          <Text style={styles.label}>Push Notifications</Text>
          <Switch
            value={form.notifyViaPush}
            onValueChange={(value) => setForm((prev) => ({ ...prev, notifyViaPush: value }))}
            disabled={isMonitoring || busy}
          />
        </View>

        <View style={styles.toggleRow}>
          <Text style={styles.label}>SMS for Critical Alerts</Text>
          <Switch
            value={form.notifyViaSMS}
            onValueChange={(value) => setForm((prev) => ({ ...prev, notifyViaSMS: value }))}
            disabled={isMonitoring || busy}
          />
        </View>

        {form.notifyViaSMS && (
          <View style={styles.configRow}>
            <Text style={styles.label}>Phone Number</Text>
            <TextInput
              style={[styles.input, styles.flexInput]}
              value={form.phoneNumber}
              onChangeText={(text) => setForm((prev) => ({ ...prev, phoneNumber: text }))}
              placeholder="+1234567890"
              keyboardType="phone-pad"
              editable={!isMonitoring && !busy}
            />
          </View>
        )}
      </View>

      {/* Active Alerts */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Active Alerts ({alerts.length})</Text>

        {alerts.length === 0 ? (
          <View style={styles.noAlertsBox}>
            <Text style={styles.noAlertsText}>
              {isMonitoring ? 'No alerts at this time ✓' : 'Enable monitoring to see alerts'}
            </Text>
          </View>
        ) : (
          alerts.map((alert) => (
            <View key={alert.id} style={[styles.alertBox, { borderLeftColor: getSeverityColor(alert.severity) }]}>
              <View style={styles.alertHeader}>
                <Text style={styles.alertIcon}>{getAlertIcon(alert.type)}</Text>
                <Text style={styles.alertTitle}>
                  {alert.type.replace(/_/g, ' ').toUpperCase()}
                  {alert.simulated ? ' (SIMULATION)' : ''}
                </Text>
                <View style={[styles.severityBadge, { backgroundColor: getSeverityColor(alert.severity) }]}>
                  <Text style={styles.severityText}>{alert.severity}</Text>
                </View>
              </View>
              <Text style={styles.alertMessage}>{alert.message}</Text>
              {alert.recommendation ? <Text style={styles.alertRecommendation}>{alert.recommendation}</Text> : null}
              <Text style={styles.alertTime}>
                {alert.distance > 0 ? `${Math.round(alert.distance)} nm along route · ` : ''}
                {alert.startsAt ? `from ${formatTime(alert.startsAt)}` : formatTime(alert.timestamp)}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Sailing AI Agent Parameters */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sailing AI Agent Parameters</Text>

        <View style={styles.aiParamRow}>
          <Text style={styles.aiParamLabel}>AI Intelligence Level</Text>
          <Text style={styles.aiParamValue}>Advanced Machine Learning</Text>
        </View>

        <View style={styles.aiParamRow}>
          <Text style={styles.aiParamLabel}>Weather Prediction Model</Text>
          <Text style={styles.aiParamValue}>Neural Network Ensemble</Text>
        </View>

        <View style={styles.aiParamRow}>
          <Text style={styles.aiParamLabel}>Alert Sensitivity</Text>
          <Text style={styles.aiParamValue}>Context-Aware Adaptive</Text>
        </View>

        <View style={styles.aiParamRow}>
          <Text style={styles.aiParamLabel}>Learning Capability</Text>
          <Text style={styles.aiParamValue}>Continuous Route-Based</Text>
        </View>

        <Text style={styles.aiDescription}>
          The AI agent continuously learns from your sailing patterns and weather conditions to provide increasingly accurate predictions and more relevant alerts.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  header: {
    backgroundColor: '#0066CC',
    padding: 20,
    paddingTop: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#E3F2FD',
  },
  section: {
    backgroundColor: '#FFFFFF',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusInfo: {
    flex: 1,
  },
  statusText: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  lastCheck: {
    fontSize: 12,
    color: '#999',
    marginTop: 8,
    fontStyle: 'italic',
  },
  routeInfo: {
    fontSize: 12,
    color: '#0066CC',
    marginTop: 8,
    fontWeight: '500',
  },
  noRouteWarning: {
    fontSize: 12,
    color: '#F57C00',
    marginTop: 8,
    fontStyle: 'italic',
  },
  configRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 8,
  },
  label: {
    fontSize: 14,
    color: '#333',
    flex: 1,
  },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 4,
    padding: 8,
    fontSize: 14,
    backgroundColor: '#FFF',
    minWidth: 80,
    textAlign: 'right',
  },
  flexInput: {
    flex: 2,
    textAlign: 'left',
    minWidth: 0,
  },
  noAlertsBox: {
    padding: 20,
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderRadius: 4,
  },
  noAlertsText: {
    color: '#2E7D32',
    fontSize: 14,
  },
  alertBox: {
    padding: 12,
    marginBottom: 12,
    backgroundColor: '#FFF',
    borderRadius: 4,
    borderLeftWidth: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  alertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  alertIcon: {
    fontSize: 24,
    marginRight: 8,
  },
  alertTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
  },
  severityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  severityText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#FFF',
    textTransform: 'uppercase',
  },
  alertMessage: {
    fontSize: 13,
    color: '#666',
    marginBottom: 4,
  },
  alertTime: {
    fontSize: 11,
    color: '#999',
    fontStyle: 'italic',
  },
  infoBox: {
    backgroundColor: '#FFFDE7',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFF9C4',
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#F57F17',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 12,
    color: '#666',
    lineHeight: 18,
  },
  // Arrival time range styles
  arrivalTimeContainer: {
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  arrivalTimeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  arrivalTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  arrivalTimeInput: {
    flex: 1,
    alignItems: 'center',
  },
  arrivalTimeInputLabel: {
    fontSize: 11,
    color: '#666',
    marginBottom: 4,
  },
  arrivalTimeTo: {
    fontSize: 14,
    color: '#666',
    marginHorizontal: 12,
  },
  arrivalTimeHint: {
    fontSize: 11,
    color: '#0066CC',
    marginTop: 4,
    fontWeight: '500',
  },
  // AI Parameters styles
  aiParamRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 8,
    backgroundColor: '#F8F9FA',
    borderRadius: 6,
    paddingHorizontal: 12,
  },
  aiParamLabel: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
  },
  aiParamValue: {
    fontSize: 14,
    color: '#0066CC',
    fontWeight: '600',
    textAlign: 'right',
  },
  aiDescription: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 8,
    lineHeight: 16,
  },
  inputDisabled: {
    backgroundColor: '#F0F0F0',
    color: '#888',
  },
  statusDetail: {
    fontSize: 13,
    color: '#333',
    marginTop: 6,
  },
  errorText: {
    fontSize: 12,
    color: '#C62828',
    marginTop: 6,
  },
  hintText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
    fontStyle: 'italic',
  },
  valueText: {
    fontSize: 14,
    color: '#0066CC',
    fontWeight: '500',
  },
  warningBox: {
    backgroundColor: '#FFF3E0',
    marginHorizontal: 16,
    marginTop: 16,
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#F57C00',
  },
  warningText: {
    fontSize: 13,
    color: '#5D4037',
  },
  linkText: {
    fontSize: 13,
    color: '#0066CC',
    fontWeight: '600',
    marginTop: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#0066CC',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#0066CC',
    fontWeight: '600',
    fontSize: 13,
  },
  alertRecommendation: {
    fontSize: 13,
    color: '#333',
    marginTop: 6,
    fontStyle: 'italic',
  },
});
