// Settings Screen for API Configuration and App Preferences
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Linking,
  Switch,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getWindyService, initializeWindyService } from '../services/windyService';
import { StormHandlingConfig } from '../types/sailing';
import { APP_VERSION } from '../utils/appVersion';
import { COPYRIGHT_TEXT } from '../data/disclaimer';
import NumberStepper from '../components/NumberStepper';
import NoaaGribSettingsGroup from '../components/NoaaGribSettingsGroup';
import OperationLogSettings from '../components/OperationLogSettings';
import { DEFAULT_SEA_ROOM_NM, SEA_ROOM_MAX_NM, SEA_ROOM_MIN_NM } from '../utils/sailingCalculations';
import { DisclaimerSummary } from '../components/Disclaimer';
import InnerTabs from '../components/InnerTabs';
import PassageSettingsGroup from '../components/PassageSettingsGroup';
import MagneticVariationGroup from '../components/MagneticVariationGroup';
import BoatShapeGroup from '../components/BoatShapeGroup';
import LaylineSettingsGroup from '../components/LaylineSettingsGroup';
import AIAgentParameters from '../components/AIAgentParameters';

const WINDY_API_KEY_STORAGE = 'windy_api_key';
export const ROUTE_FORMAT_STORAGE = 'route_format';
export const ARRIVAL_TIME_WINDOW_STORAGE = 'arrival_time_window_enabled';
export const STORM_HANDLING_CONFIG_STORAGE = 'storm_handling_config';

export type RouteFormat = 'GPX' | 'KML' | 'KMZ' | 'CSV';

export const ROUTE_FORMATS: { id: RouteFormat; label: string; extension: string; mimeType: string }[] = [
  { id: 'GPX', label: 'GPX (GPS Exchange Format)', extension: '.gpx', mimeType: 'application/gpx+xml' },
  { id: 'KML', label: 'KML (Keyhole Markup Language)', extension: '.kml', mimeType: 'application/vnd.google-earth.kml+xml' },
  { id: 'KMZ', label: 'KMZ (Compressed KML)', extension: '.kmz', mimeType: 'application/vnd.google-earth.kmz' },
  { id: 'CSV', label: 'CSV (Comma Separated Values)', extension: '.csv', mimeType: 'text/csv' },
];

const SettingsScreen: React.FC = () => {
  const [windyApiKey, setWindyApiKey] = useState('');
  const [savedApiKey, setSavedApiKey] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [validationStatus, setValidationStatus] = useState<'none' | 'valid' | 'invalid'>('none');
  const [isSaving, setIsSaving] = useState(false);
  const [selectedRouteFormat, setSelectedRouteFormat] = useState<RouteFormat>('GPX');
  const [stormConfig, setStormConfig] = useState<StormHandlingConfig>({
    hasParachuteSeaAnchor: false,
    hasJordanSeriesDrogue: false,
    autopilotReliable: true,
    defaultSeaRoomNm: DEFAULT_SEA_ROOM_NM,
  });

  // Load saved settings on mount
  useEffect(() => {
    loadSavedApiKey();
    loadRouteFormat();
    loadStormConfig();
  }, []);

  const loadRouteFormat = async () => {
    try {
      const format = await AsyncStorage.getItem(ROUTE_FORMAT_STORAGE);
      if (format && ['GPX', 'KML', 'KMZ', 'CSV'].includes(format)) {
        setSelectedRouteFormat(format as RouteFormat);
      }
    } catch (err) {
      console.error('Failed to load route format:', err);
    }
  };

  const saveRouteFormat = async (format: RouteFormat) => {
    try {
      await AsyncStorage.setItem(ROUTE_FORMAT_STORAGE, format);
      setSelectedRouteFormat(format);
    } catch (err) {
      Alert.alert('Error', 'Failed to save route format preference');
    }
  };

  const loadStormConfig = async () => {
    try {
      const stored = await AsyncStorage.getItem(STORM_HANDLING_CONFIG_STORAGE);
      if (stored) {
        setStormConfig(JSON.parse(stored));
      }
    } catch (err) {
      console.error('Failed to load storm config:', err);
    }
  };

  const saveStormConfig = async (updated: StormHandlingConfig) => {
    try {
      setStormConfig(updated);
      await AsyncStorage.setItem(STORM_HANDLING_CONFIG_STORAGE, JSON.stringify(updated));
    } catch (err) {
      Alert.alert('Error', 'Failed to save storm handling configuration');
    }
  };

  const loadSavedApiKey = async () => {
    try {
      const storedApiKey = await AsyncStorage.getItem(WINDY_API_KEY_STORAGE);
      if (storedApiKey) {
        setWindyApiKey(storedApiKey);
        setSavedApiKey(storedApiKey);
        setValidationStatus('valid'); // Assume valid if saved
      }
    } catch (err) {
      console.error('Failed to load API key:', err);
    }
  };

  const validateApiKey = async () => {
    if (!windyApiKey.trim()) {
      Alert.alert('Error', 'Please enter an API key');
      return;
    }

    setIsValidating(true);
    setValidationStatus('none');

    try {
      // Initialize service with new key and test it
      initializeWindyService(windyApiKey.trim());
      const windyService = getWindyService();

      // Test API call with a sample location (Miami)
      const result = await windyService.getCurrentConditions({
        latitude: 25.7617,
        longitude: -80.1918,
      });

      if (result.error) {
        setValidationStatus('invalid');
        Alert.alert('Invalid API Key', result.error);
      } else if (result.forecast) {
        setValidationStatus('valid');
        Alert.alert(
          'API Key Valid',
          `Successfully connected to Windy.com!\n\nCurrent conditions at test location:\nWind: ${result.forecast.windSpeed.toFixed(1)} kts\nWaves: ${result.forecast.waveHeight.toFixed(1)} m`
        );
      } else {
        setValidationStatus('invalid');
        Alert.alert('Validation Failed', 'Could not verify API key. Please check and try again.');
      }
    } catch (err) {
      setValidationStatus('invalid');
      Alert.alert('Validation Error', 'Failed to validate API key. Check your internet connection.');
    } finally {
      setIsValidating(false);
    }
  };

  const saveApiKey = async () => {
    if (!windyApiKey.trim()) {
      Alert.alert('Error', 'Please enter an API key');
      return;
    }

    setIsSaving(true);

    try {
      const keyToSave = windyApiKey.trim();
      await AsyncStorage.setItem(WINDY_API_KEY_STORAGE, keyToSave);
      initializeWindyService(keyToSave);
      setSavedApiKey(keyToSave);
      setWindyApiKey(''); // Clear the input field after saving
      Alert.alert('Success', 'Windy API key saved successfully!');
    } catch (err) {
      Alert.alert('Error', 'Failed to save API key');
    } finally {
      setIsSaving(false);
    }
  };

  const clearApiKey = async () => {
    Alert.alert(
      'Clear API Key',
      'Are you sure you want to remove your Windy API key?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            try {
              await AsyncStorage.removeItem(WINDY_API_KEY_STORAGE);
              setWindyApiKey('');
              setSavedApiKey('');
              setValidationStatus('none');
              initializeWindyService('');
              Alert.alert('Cleared', 'API key has been removed');
            } catch (err) {
              Alert.alert('Error', 'Failed to clear API key');
            }
          },
        },
      ]
    );
  };

  const openWindyApiPage = () => {
    Linking.openURL('https://api.windy.com/keys');
  };

  return (
    <InnerTabs
      tabs={[
        {
          key: 'passage',
          label: 'Passage',
          render: () => (
            <View>
              <PassageSettingsGroup />
              <MagneticVariationGroup />
              <BoatShapeGroup />
              <LaylineSettingsGroup />
            </View>
          ),
        },
        {
          key: 'agent',
          label: 'AI Agent',
          render: () => (
            <View>
              <AIAgentParameters />
            </View>
          ),
        },
        {
          key: 'weather',
          label: 'Weather API',
          render: () => (
            <View>
      {/* Windy API Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Windy.com API Configuration</Text>

        <Text style={styles.description}>
          To fetch real-time weather data along your sailing routes, you need a Windy.com API key.
          The API is free for personal use with limited requests.
        </Text>

        <TouchableOpacity style={styles.linkButton} onPress={openWindyApiPage}>
          <Text style={styles.linkButtonText}>Get Free API Key from Windy.com</Text>
        </TouchableOpacity>

        <View style={styles.inputContainer}>
          <Text style={styles.label}>API Key</Text>
          <TextInput
            style={styles.input}
            placeholder="Paste your Windy API key here"
            value={windyApiKey}
            onChangeText={setWindyApiKey}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry={false}
          />

          {/* Status Indicator */}
          {validationStatus !== 'none' && (
            <View style={styles.statusContainer}>
              <View
                style={[
                  styles.statusDot,
                  validationStatus === 'valid' ? styles.statusValid : styles.statusInvalid,
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  validationStatus === 'valid' ? styles.statusTextValid : styles.statusTextInvalid,
                ]}
              >
                {validationStatus === 'valid' ? 'API Key Valid' : 'API Key Invalid'}
              </Text>
            </View>
          )}

          {!!savedApiKey && (
            <Text style={styles.savedIndicator}>
              API key saved ({savedApiKey.substring(0, 8)}...)
            </Text>
          )}
        </View>

        {/* Action Buttons */}
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.button, styles.validateButton]}
            onPress={validateApiKey}
            disabled={isValidating || !windyApiKey.trim()}
          >
            {isValidating ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.buttonText}>Validate</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.saveButton]}
            onPress={saveApiKey}
            disabled={isSaving || !windyApiKey.trim()}
          >
            {isSaving ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.buttonText}>Save</Text>
            )}
          </TouchableOpacity>
        </View>

        {!!savedApiKey && (
          <TouchableOpacity style={styles.clearButton} onPress={clearApiKey}>
            <Text style={styles.clearButtonText}>Clear Saved API Key</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Help Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>How to Get Your API Key</Text>

        <View style={styles.stepContainer}>
          <Text style={styles.step}>1. Visit api.windy.com/keys</Text>
          <Text style={styles.step}>2. Sign in with your Windy account (or create one)</Text>
          <Text style={styles.step}>3. Click "New Key" and select "Point Forecast API"</Text>
          <Text style={styles.step}>4. Copy the generated API key</Text>
          <Text style={styles.step}>5. Paste it above, click "Validate" then "Save"</Text>
        </View>

        <Text style={styles.note}>
          Note: Make sure to select "Point Forecast API" when creating your key.
          Keys for other services (map forecast, webcams) will not work.
          The free tier allows up to 1000 API calls per day.
        </Text>
      </View>

            </View>
          ),
        },
        {
          key: 'noaa',
          label: 'NOAA GRIB',
          render: () => <NoaaGribSettingsGroup />,
        },
        {
          key: 'export',
          label: 'Route Export',
          render: () => (
            <View>
      {/* Route Format Selection */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Route Export Format</Text>
        <Text style={styles.description}>
          Select the default format for exporting and importing sailing routes.
        </Text>

        <View style={styles.formatOptions}>
          {ROUTE_FORMATS.map((format) => (
            <TouchableOpacity
              key={format.id}
              style={[
                styles.formatOption,
                selectedRouteFormat === format.id && styles.formatOptionSelected,
              ]}
              onPress={() => saveRouteFormat(format.id)}
            >
              <View style={styles.formatRadio}>
                {selectedRouteFormat === format.id && (
                  <View style={styles.formatRadioSelected} />
                )}
              </View>
              <View style={styles.formatInfo}>
                <Text style={[
                  styles.formatLabel,
                  selectedRouteFormat === format.id && styles.formatLabelSelected,
                ]}>
                  {format.id}
                </Text>
                <Text style={styles.formatDescription}>{format.label}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.note}>
          GPX is recommended for most navigation apps. KML/KMZ work with Google Earth.
          CSV provides a spreadsheet-compatible format with all waypoint data.
        </Text>
      </View>

            </View>
          ),
        },
        {
          key: 'storm',
          label: 'Storm Equipment',
          render: () => (
            <View>
      {/* Storm Handling Equipment */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>⛈️ Storm Handling Equipment</Text>
        <Text style={styles.description}>
          Configure your Lagoon 440's heavy weather equipment. This determines which storm tactics
          (heave-to vs. run off) the route planner will recommend for each waypoint.
        </Text>

        <View style={styles.stormToggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.stormLabel}>Parachute Sea Anchor</Text>
            <Text style={styles.stormHint}>Bow-deployed for heave-to stability</Text>
          </View>
          <Switch
            value={stormConfig.hasParachuteSeaAnchor}
            onValueChange={(v) => saveStormConfig({ ...stormConfig, hasParachuteSeaAnchor: v })}
            trackColor={{ false: '#DDD', true: '#0066CC' }}
          />
        </View>

        <View style={styles.stormToggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.stormLabel}>Jordan Series Drogue</Text>
            <Text style={styles.stormHint}>Stern drogue for speed control when running off</Text>
          </View>
          <Switch
            value={stormConfig.hasJordanSeriesDrogue}
            onValueChange={(v) => saveStormConfig({ ...stormConfig, hasJordanSeriesDrogue: v })}
            trackColor={{ false: '#DDD', true: '#0066CC' }}
          />
        </View>

        <View style={styles.stormToggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.stormLabel}>Autopilot Reliable in Heavy Weather</Text>
            <Text style={styles.stormHint}>Can the autopilot hold course in storm conditions?</Text>
          </View>
          <Switch
            value={stormConfig.autopilotReliable}
            onValueChange={(v) => saveStormConfig({ ...stormConfig, autopilotReliable: v })}
            trackColor={{ false: '#DDD', true: '#0066CC' }}
          />
        </View>

        <View style={styles.configRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.stormLabel}>Default Sea Room (nm)</Text>
            <Text style={styles.stormHint}>Available distance downwind before land</Text>
          </View>
          <NumberStepper
            value={stormConfig.defaultSeaRoomNm}
            onChange={(nm) => saveStormConfig({ ...stormConfig, defaultSeaRoomNm: nm })}
            min={SEA_ROOM_MIN_NM}
            max={SEA_ROOM_MAX_NM}
            step={1}
            unit="nm"
            accessibilityLabel="Default sea room in nautical miles"
            testID="sea-room-stepper"
          />
        </View>

        <View style={styles.stormInfoBox}>
          <Text style={styles.stormInfoTitle}>Lagoon 440 Storm Tactics</Text>
          <Text style={styles.stormInfoText}>
            <Text style={{ fontWeight: '600' }}>Heave-To</Text> (up to 35–45 kts): Back storm jib, deep reef main, wheel to windward. Creates protective wave slick. Best when sea room is limited or crew needs rest.{'\n\n'}
            <Text style={{ fontWeight: '600' }}>Run Off</Text> (45+ kts / survival): Run downwind with Jordan Series Drogue for speed control. Requires ample sea room. Without a drogue, high windage can cause uncontrolled surfing.{'\n\n'}
            <Text style={{ fontWeight: '600' }}>Critical:</Text> If bridge deck slamming becomes violent during heave-to, turn downwind immediately. Remove bimini/flybridge enclosures to reduce windage.
          </Text>
        </View>
      </View>

            </View>
          ),
        },
        {
          key: 'oplog',
          label: 'Operation Log',
          render: () => <OperationLogSettings />,
        },
        {
          key: 'about',
          label: 'About',
          render: () => (
            <View>
      {/* About Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>About Sailing AI</Text>
        <Text style={styles.aboutText}>
          Sailing AI is a comprehensive sailing assistant for your Lagoon 440 catamaran.
          Features include route planning, AI-powered weather monitoring, polar diagrams, and sail configuration recommendations.
        </Text>
        <Text style={styles.version}>Version {APP_VERSION}</Text>
        <DisclaimerSummary />
        <Text style={styles.copyright} testID="about-copyright">{COPYRIGHT_TEXT}</Text>
      </View>

            </View>
          ),
        },
      ]}
    />
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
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
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  description: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginBottom: 12,
  },
  linkButton: {
    marginBottom: 16,
  },
  linkButtonText: {
    color: '#0066CC',
    fontSize: 14,
    fontWeight: '600',
  },
  inputContainer: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    backgroundColor: '#FAFAFA',
  },
  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  statusValid: {
    backgroundColor: '#4CAF50',
  },
  statusInvalid: {
    backgroundColor: '#F44336',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusTextValid: {
    color: '#4CAF50',
  },
  statusTextInvalid: {
    color: '#F44336',
  },
  savedIndicator: {
    fontSize: 12,
    color: '#4CAF50',
    marginTop: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  validateButton: {
    backgroundColor: '#00ACC1',
  },
  saveButton: {
    backgroundColor: '#4CAF50',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  clearButton: {
    marginTop: 12,
    alignItems: 'center',
  },
  clearButtonText: {
    color: '#F44336',
    fontSize: 14,
  },
  stepContainer: {
    marginBottom: 12,
  },
  step: {
    fontSize: 14,
    color: '#333',
    marginBottom: 8,
    paddingLeft: 8,
  },
  note: {
    fontSize: 12,
    color: '#888',
    fontStyle: 'italic',
  },
  aboutText: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginBottom: 8,
  },
  version: {
    fontSize: 12,
    color: '#999',
  },
  copyright: {
    fontSize: 13,
    color: '#444',
    marginTop: 10,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  formatOptions: {
    marginVertical: 12,
  },
  formatOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#FAFAFA',
  },
  formatOptionSelected: {
    borderColor: '#0066CC',
    backgroundColor: '#E3F2FD',
  },
  formatRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#0066CC',
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  formatRadioSelected: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#0066CC',
  },
  formatInfo: {
    flex: 1,
  },
  formatLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  formatLabelSelected: {
    color: '#0066CC',
  },
  formatDescription: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  stormToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingVertical: 6,
  },
  stormLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  stormHint: {
    fontSize: 11,
    color: '#888',
    marginTop: 2,
  },
  stormInfoBox: {
    backgroundColor: '#FFF3E0',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#FFE0B2',
  },
  stormInfoTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#E65100',
    marginBottom: 6,
  },
  stormInfoText: {
    fontSize: 12,
    color: '#555',
    lineHeight: 18,
  },
  configRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
});

export default SettingsScreen;
