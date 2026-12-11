// Enhanced Route Screen with Sail Configuration, Engine Mode, and Daylight Arrival Validation
// Comprehensive route management with all new features

import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Modal,
  FlatList,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import CompareRoutesModal from '../components/CompareRoutesModal';
import * as FileSystem from 'expo-file-system/legacy'; // SDK 54+: the classic API lives in /legacy
import * as Sharing from 'expo-sharing';
import { saveRoute as storeRoute } from '../services/routeStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  Route,
  Waypoint,
} from '../types/sailing';
import { useAuth } from '../contexts/AuthContext';
import { parseGPX, generateRoute, getRouteFileExtension, getRouteMimeType } from '../utils/gpxHandler';
import { validateDaylightArrival } from '../services/routePlanningService';
import { formatToDDM } from '../utils/coordinateParser';
import { calculateDistance, calculateBearing } from '../utils/sailingCalculations';
import { getReefingRecommendation } from '../data/lagoon440Polar';
import { ROUTE_FORMAT_STORAGE, RouteFormat } from './SettingsScreen';
import { departureArrivalLine } from '../utils/routeHeader';
import SailingConditionsPanel from '../components/SailingConditionsPanel';
import WaypointForecastCard from '../components/WaypointForecastCard';
import { waypointPosition } from '../utils/waypointForecast';

// Calculate route statistics from waypoints
const calculateRouteStatistics = (route: Route | null) => {
  if (!route || route.waypoints.length === 0) {
    return { avgWaves: 0, maxWaves: 0, avgWind: 0, maxWind: 0, totalDistance: 0 };
  }

  let totalWaves = 0;
  let maxWaves = 0;
  let totalWind = 0;
  let maxWind = 0;
  let weatherCount = 0;
  let totalDistance = 0;

  for (const wp of route.waypoints) {
    // Sum up distances
    if (wp.legDistance) {
      totalDistance += wp.legDistance;
    }

    // Process weather data
    if (wp.weatherForecast) {
      const waveHeight = wp.weatherForecast.waveHeight || 0;
      const windSpeed = wp.weatherForecast.windSpeed || 0;

      totalWaves += waveHeight;
      totalWind += windSpeed;
      weatherCount++;

      if (waveHeight > maxWaves) maxWaves = waveHeight;
      if (windSpeed > maxWind) maxWind = windSpeed;
    }
  }

  return {
    avgWaves: weatherCount > 0 ? totalWaves / weatherCount : 0,
    maxWaves,
    avgWind: weatherCount > 0 ? totalWind / weatherCount : 0,
    maxWind,
    totalDistance,
  };
};

const RouteScreenEnhanced: React.FC = () => {
  const { user } = useAuth();
  const [currentRoute, setCurrentRoute] = useState<Route | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [editingWaypoint, setEditingWaypoint] = useState<Waypoint | null>(null);

  // Waypoint form fields
  const [waypointName, setWaypointName] = useState('');
  const [waypointLat, setWaypointLat] = useState('');
  const [waypointLon, setWaypointLon] = useState('');
  const [useEngine, setUseEngine] = useState(false);
  const [selectedSailConfig, setSelectedSailConfig] = useState<string>('main+jib');

  // Load exported route from AsyncStorage when tab becomes focused
  const loadExportedRoute = useCallback(async () => {
    try {
      console.log('Loading route from AsyncStorage...');
      const stored = await AsyncStorage.getItem('activeRoute');
      if (stored) {
        const route = JSON.parse(stored);
        // Ensure dates are properly parsed
        if (route.createdAt) route.createdAt = new Date(route.createdAt);
        if (route.updatedAt) route.updatedAt = new Date(route.updatedAt);
        if (route.startDate) route.startDate = new Date(route.startDate);
        route.waypoints = route.waypoints.map((wp: any) => ({
          ...wp,
          estimatedArrival: wp.estimatedArrival ? new Date(wp.estimatedArrival) : undefined,
          arrivalTime: wp.arrivalTime ? new Date(wp.arrivalTime) : undefined,
        }));
        console.log('Loaded route with', route.waypoints.length, 'waypoints');
        setCurrentRoute(route);
      } else {
        console.log('No route found in AsyncStorage');
      }
    } catch (err) {
      console.error('Failed to load exported route:', err);
    }
  }, []);

  // Reload route every time the screen gains focus
  useFocusEffect(
    useCallback(() => {
      loadExportedRoute();
    }, [loadExportedRoute])
  );

  // Sail configuration options (including Lagoon 440 factory reefing points)
  const sailConfigurations = [
    { id: 'main+jib', label: 'Main + Jib', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 0, headsailReef: 0 } },
    { id: 'main+genoa', label: 'Main + Genoa', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 0, headsailReef: 0 } },
    { id: 'reef1', label: '1st Reef Main + Jib (15-20 kts)', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 1, headsailReef: 0 } },
    { id: 'reef1+headsail1', label: '1st Reef Main + Reefed Jib (18-22 kts)', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 1, headsailReef: 1 } },
    { id: 'reef2', label: '2nd Reef Main + Reefed Jib (20-25 kts)', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 2, headsailReef: 1 } },
    { id: 'reef3', label: 'Deep Reef Main + Heavy Reef Jib (25-30 kts)', config: { mainSail: true, jib: true, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 3, headsailReef: 2 } },
    { id: 'asymmetrical', label: 'Asymmetrical Spinnaker', config: { mainSail: true, jib: false, asymmetrical: true, spinnaker: false, codeZero: false, stormJib: false, reefLevel: 0, headsailReef: 0 } },
    { id: 'spinnaker', label: 'Spinnaker', config: { mainSail: true, jib: false, asymmetrical: false, spinnaker: true, codeZero: false, stormJib: false, reefLevel: 0, headsailReef: 0 } },
    { id: 'codezero', label: 'Code Zero', config: { mainSail: false, jib: false, asymmetrical: false, spinnaker: false, codeZero: true, stormJib: false, reefLevel: 0, headsailReef: 0 } },
    { id: 'storm', label: 'Storm Jib + Deep Reef Main (30+ kts)', config: { mainSail: true, jib: false, asymmetrical: false, spinnaker: false, codeZero: false, stormJib: true, reefLevel: 3, headsailReef: 3 } },
  ];

  const saveRouteToProfile = async () => {
    if (!currentRoute || currentRoute.waypoints.length === 0) {
      Alert.alert('No Route', 'Please create or import a route first.');
      return;
    }
    try {
      // Saved on the device immediately and synced to the cloud when online
      const updatedRoute = await storeRoute(user?.id || 'guest', currentRoute);
      setCurrentRoute(updatedRoute);
      Alert.alert('Success', `Route "${currentRoute.name}" has been saved to your profile.`);
    } catch (err) {
      Alert.alert('Error', 'Failed to save route to profile.');
    }
  };

  const handleImportGPX = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/gpx+xml',
        copyToCacheDirectory: true,
      });

      if (result.canceled) return;

      const fileUri = result.assets[0].uri;
      const gpxContent = await FileSystem.readAsStringAsync(fileUri);
      const parseResult = await parseGPX(gpxContent);

      if (parseResult.error || parseResult.waypoints.length === 0) {
        Alert.alert('Error', parseResult.error || 'No waypoints found in GPX file');
        return;
      }

      const newRoute: Route = {
        id: `route-${Date.now()}`,
        name: result.assets[0].name.replace('.gpx', ''),
        waypoints: parseResult.waypoints,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      setCurrentRoute(newRoute);
      Alert.alert('Success', `Imported ${parseResult.waypoints.length} waypoints`);
    } catch (error) {
      Alert.alert('Import Failed', 'Could not import GPX file');
    }
  };

  const handleExportRoute = async () => {
    console.log('Export Route clicked, currentRoute:', currentRoute);
    if (!currentRoute || currentRoute.waypoints.length === 0) {
      Alert.alert('No Route', 'Please create a route with waypoints first, or use "Plan Route Automatically" on the Sailing tab.');
      return;
    }

    try {
      // Load preferred route format from settings
      const savedFormat = await AsyncStorage.getItem(ROUTE_FORMAT_STORAGE);
      const format: RouteFormat = (savedFormat as RouteFormat) || 'GPX';

      console.log('Exporting route with', currentRoute.waypoints.length, 'waypoints in', format, 'format');

      // Ensure route has proper date objects before generating
      const routeForExport = {
        ...currentRoute,
        createdAt: currentRoute.createdAt instanceof Date ? currentRoute.createdAt : new Date(currentRoute.createdAt || Date.now()),
        updatedAt: currentRoute.updatedAt instanceof Date ? currentRoute.updatedAt : new Date(currentRoute.updatedAt || Date.now()),
      };

      const routeContent = generateRoute(routeForExport, format);
      const fileExtension = getRouteFileExtension(format);
      const mimeType = getRouteMimeType(format);

      // Generate filename from Start-End coordinates and start date
      const startWp = currentRoute.waypoints[0];
      const endWp = currentRoute.waypoints[currentRoute.waypoints.length - 1];
      const startDate = currentRoute.startDate ? new Date(currentRoute.startDate) : new Date();
      const dateStr = startDate.toISOString().split('T')[0]; // YYYY-MM-DD

      const startCoords = `${startWp.latitude.toFixed(2)}_${startWp.longitude.toFixed(2)}`;
      const endCoords = `${endWp.latitude.toFixed(2)}_${endWp.longitude.toFixed(2)}`;
      const fileName = `Route_${startCoords}_to_${endCoords}_${dateStr}${fileExtension}`.replace(/[^\w\d.-]/g, '_');

      // Web platform - direct download using data URI (more reliable)
      if (Platform.OS === 'web') {
        console.log('Web export: creating download for', fileName);
        console.log('Route content length:', routeContent.length);
        try {
          // Use data URI approach which is more reliable across browsers
          const dataUri = `data:${mimeType};charset=utf-8,` + encodeURIComponent(routeContent);
          // Access DOM via globalThis for React Native Web compatibility
          const doc = (globalThis as any).document;
          const win = (globalThis as any).window;
          if (doc && win) {
            const link = doc.createElement('a');
            link.setAttribute('href', dataUri);
            link.setAttribute('download', fileName);
            link.style.visibility = 'hidden';
            doc.body.appendChild(link);
            link.click();
            doc.body.removeChild(link);
            console.log('Download triggered successfully');
            Alert.alert('Export Successful', `Route downloaded as ${fileName}`);
          } else {
            // Fallback for environments without DOM
            Alert.alert('Export', `Route generated but download not supported in this environment.\nContent length: ${routeContent.length} bytes`);
          }
        } catch (webError) {
          console.error('Web export error:', webError);
          // Fallback: try opening in new window
          try {
            const win = (globalThis as any).window;
            const newWindow = win?.open('', '_blank');
            if (newWindow) {
              newWindow.document.write(`<pre>${routeContent}</pre>`);
              newWindow.document.title = fileName;
              Alert.alert('Export', 'Route content opened in new tab. Right-click and Save As to download.');
            } else {
              Alert.alert('Export Failed', 'Could not open download. Check popup blocker settings.');
            }
          } catch (e) {
            Alert.alert('Export Failed', 'Web export not supported');
          }
        }
        return;
      }

      // Mobile platform - use file system and sharing
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, routeContent);

      const sharingAvailable = await Sharing.isAvailableAsync();
      if (sharingAvailable) {
        await Sharing.shareAsync(fileUri, {
          mimeType: mimeType,
          dialogTitle: `Save ${format} Route File`,
        });
      } else {
        Alert.alert('Export Successful', `Route exported to:\n${fileUri}`);
      }
    } catch (error) {
      console.error('Export error:', error);
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      Alert.alert('Export Failed', `Could not export route file: ${errorMsg}`);
    }
  };

  const openWaypointModal = (waypoint?: Waypoint) => {
    if (waypoint) {
      setEditingWaypoint(waypoint);
      setWaypointName(waypoint.name);
      setWaypointLat(waypoint.latitude.toString());
      setWaypointLon(waypoint.longitude.toString());
      setUseEngine(waypoint.useEngine || false);

      // Determine sail config
      if (waypoint.sailConfiguration) {
        const matchingSail = sailConfigurations.find(sc =>
          JSON.stringify(sc.config) === JSON.stringify(waypoint.sailConfiguration)
        );
        setSelectedSailConfig(matchingSail?.id || 'main+jib');
      }
    } else {
      setEditingWaypoint(null);
      setWaypointName('');
      setWaypointLat('');
      setWaypointLon('');
      setUseEngine(false);
      setSelectedSailConfig('main+jib');
    }
    setModalVisible(true);
  };

  const saveWaypoint = () => {
    if (!waypointName || !waypointLat || !waypointLon) {
      Alert.alert('Validation Error', 'Please fill all fields');
      return;
    }

    const lat = parseFloat(waypointLat);
    const lon = parseFloat(waypointLon);

    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      Alert.alert('Validation Error', 'Invalid coordinates');
      return;
    }

    const selectedConfig = sailConfigurations.find(sc => sc.id === selectedSailConfig);

    const waypoint: Waypoint = {
      id: editingWaypoint?.id || `wp-${Date.now()}`,
      name: waypointName,
      latitude: lat,
      longitude: lon,
      coordinates: { latitude: lat, longitude: lon },
      order: editingWaypoint?.order || (currentRoute?.waypoints.length || 0) + 1,
      arrived: editingWaypoint?.arrived || false,
      sailConfiguration: useEngine ? undefined : selectedConfig?.label,
      useEngine,
    };

    // Daylight arrival matters only at the final waypoint (End Point), not on the way (v3.1 #3)
    const waypoints = currentRoute?.waypoints ?? [];
    const isFinal = editingWaypoint
      ? waypoints.length > 0 && waypoints[waypoints.length - 1].id === editingWaypoint.id
      : true; // a new waypoint is added at the end of the route
    const daylightCheck = validateDaylightArrival(waypoint, { latitude: lat, longitude: lon });
    if (isFinal && !daylightCheck.isValid && waypoint.estimatedArrival) {
      Alert.alert(
        'Daylight Warning',
        daylightCheck.message || 'Arrival outside daylight hours',
        [
          { text: 'Save Anyway', onPress: () => finalizeWaypoint(waypoint) },
          { text: 'Cancel', style: 'cancel' }
        ]
      );
    } else {
      finalizeWaypoint(waypoint);
    }
  };

  const finalizeWaypoint = (waypoint: Waypoint) => {
    if (editingWaypoint) {
      // Update existing
      const updatedWaypoints = currentRoute!.waypoints.map(wp =>
        wp.id === waypoint.id ? waypoint : wp
      );
      setCurrentRoute({
        ...currentRoute!,
        waypoints: updatedWaypoints,
        updatedAt: new Date(),
      });
    } else {
      // Add new
      const newWaypoints = [...(currentRoute?.waypoints || []), waypoint];
      if (currentRoute) {
        setCurrentRoute({
          ...currentRoute,
          waypoints: newWaypoints,
          updatedAt: new Date(),
        });
      } else {
        setCurrentRoute({
          id: `route-${Date.now()}`,
          name: 'New Route',
          waypoints: newWaypoints,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
    }
    setModalVisible(false);
  };

  const deleteWaypoint = (waypointId: string) => {
    if (currentRoute!.waypoints.length <= 2) {
      Alert.alert('Cannot Delete', 'A route must have at least 2 waypoints.');
      return;
    }
    Alert.alert(
      'Delete Waypoint',
      'Are you sure you want to delete this waypoint?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            const updatedWaypoints = currentRoute!.waypoints.filter(wp => wp.id !== waypointId);
            setCurrentRoute({
              ...currentRoute!,
              waypoints: updatedWaypoints,
              updatedAt: new Date(),
            });
          }
        }
      ]
    );
  };

  const moveWaypoint = (index: number, direction: 'up' | 'down') => {
    const waypoints = [...currentRoute!.waypoints];
    const newIndex = direction === 'up' ? index - 1 : index + 1;

    if (newIndex < 0 || newIndex >= waypoints.length) return;

    [waypoints[index], waypoints[newIndex]] = [waypoints[newIndex], waypoints[index]];

    // Update order
    waypoints.forEach((wp, i) => {
      wp.order = i + 1;
    });

    setCurrentRoute({
      ...currentRoute!,
      waypoints,
      updatedAt: new Date(),
    });
  };

  const getSailConfigLabel = (waypoint: Waypoint): string => {
    if (waypoint.useEngine) return 'Engine';

    const config = waypoint.sailConfiguration;
    if (!config) return 'N/A';

    // If it's a string (from route planning service), use it directly
    if (typeof config === 'string') {
      // Calculate trim angle to AWA
      const trimAngle = waypoint.weatherForecast
        ? Math.abs(waypoint.weatherForecast.direction - 45)
        : 0;
      return `${config} @ ${trimAngle.toFixed(0)}° AWA`;
    }

    // If it's an object, find matching label
    const match = sailConfigurations.find(sc =>
      JSON.stringify(sc.config) === JSON.stringify(config)
    );
    const label = match?.label || 'Custom';
    const trimAngle = waypoint.weatherForecast
      ? Math.abs(waypoint.weatherForecast.direction - 45)
      : 0;
    return `${label} @ ${trimAngle.toFixed(0)}° AWA`;
  };

  // Calculate waypoint details including distance, bearing, elapsed time
  const getWaypointDetails = (item: Waypoint, index: number) => {
    const weather = item.weatherForecast;

    // Use pre-calculated values from route planning if available
    const elapsedHours = item.elapsedTime || 0;
    const legTime = item.legTime || 0;
    const distanceFromStart = item.distanceFromStart || 0;
    const legDistance = item.legDistance || 0;
    const cog = item.cog || 0;
    const sog = item.sog || 0;

    // Fallback calculation if not available from route planning
    let distanceNm = legDistance;
    let bearing = cog;
    let speed = sog;

    if (index > 0 && currentRoute && !item.elapsedTime) {
      const prevWp = currentRoute.waypoints[index - 1];
      distanceNm = calculateDistance(
        { latitude: prevWp.latitude, longitude: prevWp.longitude },
        { latitude: item.latitude, longitude: item.longitude }
      );
      bearing = calculateBearing(
        { latitude: prevWp.latitude, longitude: prevWp.longitude },
        { latitude: item.latitude, longitude: item.longitude }
      );

      if (prevWp.estimatedArrival && item.estimatedArrival) {
        const prevTime = new Date(prevWp.estimatedArrival).getTime();
        const currTime = new Date(item.estimatedArrival).getTime();
        const legElapsed = (currTime - prevTime) / (1000 * 60 * 60);
        if (legElapsed > 0) {
          speed = distanceNm / legElapsed;
        }
      }
    }

    // Calculate TWA from wind direction and bearing
    const windDir = weather?.windDirection || weather?.direction || 0;
    const twa = windDir ? Math.abs(windDir - bearing) % 180 : 0;

    return {
      distanceNm,
      distanceFromStart,
      bearing,
      elapsedHours, // Cumulative elapsed time from departure
      legTime, // Time for this leg only
      speed,
      windSpeed: weather?.windSpeed || 0,
      windDirection: windDir,
      twa,
      awa: twa * 0.85, // Approximate AWA from TWA
      cog: bearing,
      sog: speed,
      currentSpeed: item.currentSpeed || 0,
      currentDirection: item.currentDirection || 0,
    };
  };

  const renderWaypoint = ({ item, index }: { item: Waypoint; index: number }) => {
    // Only check daylight arrival for the final waypoint
    const isLastWaypoint = currentRoute && index === currentRoute.waypoints.length - 1;
    const daylightCheck = (isLastWaypoint && item.estimatedArrival)
      ? validateDaylightArrival(item, { latitude: item.latitude, longitude: item.longitude })
      : { isValid: true };

    const details = getWaypointDetails(item, index);

    return (
      <TouchableOpacity
        style={[styles.waypointCard, !daylightCheck.isValid && styles.waypointCardWarning]}
        onPress={() => openWaypointModal(item)}
        activeOpacity={0.7}
      >
        {/* Header Row - Name and Order */}
        <View style={styles.waypointHeader}>
          <View style={styles.waypointNumber}>
            <Text style={styles.waypointNumberText}>{item.order || index + 1}</Text>
          </View>
          <View style={styles.waypointInfo}>
            <Text style={styles.waypointName}>{item.name}</Text>
            <Text style={styles.waypointCoords}>
              {formatToDDM({ latitude: item.latitude, longitude: item.longitude })}
            </Text>
          </View>
          {item.arrived && (
            <View style={styles.arrivedBadge}>
              <Text style={styles.arrivedText}>✓</Text>
            </View>
          )}
          <Text style={[styles.modeIndicator, item.useEngine ? styles.engineIndicator : styles.sailIndicator]}>
            {item.useEngine ? '⚙️' : '⛵'}
          </Text>
          {item.usePreventer && (
            <View style={{ backgroundColor: '#E65100', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginLeft: 4 }}>
              <Text style={{ color: '#FFF', fontSize: 9, fontWeight: '700' }}>PREVENTER</Text>
            </View>
          )}
        </View>

        {/* Data Grid */}
        <View style={styles.dataGrid}>
          {/* Row 1: Time and Position */}
          <View style={styles.dataRow}>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Total Time</Text>
              <Text style={styles.dataCellValue}>
                {`${Math.floor(details.elapsedHours)}:${String(Math.round((details.elapsedHours % 1) * 60)).padStart(2, '0')}`}
              </Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Leg Time</Text>
              <Text style={styles.dataCellValue}>
                {index === 0 ? '--' : `${Math.floor(details.legTime)}:${String(Math.round((details.legTime % 1) * 60)).padStart(2, '0')}`}
              </Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Total Dist</Text>
              <Text style={styles.dataCellValue}>{details.distanceFromStart.toFixed(1)} nm</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Leg Dist</Text>
              <Text style={styles.dataCellValue}>{index === 0 ? '--' : `${details.distanceNm.toFixed(1)} nm`}</Text>
            </View>
          </View>

          {/* Row 2: Navigation */}
          <View style={styles.dataRow}>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Heading</Text>
              <Text style={styles.dataCellValue}>{details.bearing.toFixed(0)}°</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Speed</Text>
              <Text style={styles.dataCellValue}>{details.speed.toFixed(1)} kts</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>COG</Text>
              <Text style={styles.dataCellValue}>{details.cog.toFixed(0)}°</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>SOG</Text>
              <Text style={styles.dataCellValue}>{details.sog.toFixed(1)} kts</Text>
            </View>
          </View>

          {/* Row 3: Wind Data */}
          <View style={styles.dataRow}>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Wind</Text>
              <Text style={styles.dataCellValue}>{details.windSpeed.toFixed(0)} kts</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Wind Dir</Text>
              <Text style={styles.dataCellValue}>{details.windDirection.toFixed(0)}°</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>TWA</Text>
              <Text style={styles.dataCellValue}>{details.twa.toFixed(0)}°</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>AWA</Text>
              <Text style={styles.dataCellValue}>{details.awa.toFixed(0)}°</Text>
            </View>
          </View>

          {/* Row 4: Current */}
          <View style={styles.dataRow}>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Current</Text>
              <Text style={styles.dataCellValue}>{details.currentSpeed.toFixed(1)} kts</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Cur Dir</Text>
              <Text style={styles.dataCellValue}>{details.currentDirection.toFixed(0)}°</Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Mode</Text>
              <Text style={[styles.dataCellValue, item.useEngine && styles.engineMode]}>
                {item.useEngine ? 'Engine' : 'Sail'}
              </Text>
            </View>
            <View style={styles.dataCell}>
              <Text style={styles.dataCellLabel}>Config</Text>
              <Text style={styles.dataCellValue} numberOfLines={1}>
                {item.sailConfiguration || 'Main+Jib'}
              </Text>
            </View>
          </View>
        </View>

        {/* Sail Config and ETA Row */}
        <View style={styles.waypointFooter}>
          <View style={styles.sailConfigBox}>
            <Text style={styles.sailConfigLabel}>Sail Config:</Text>
            <Text style={[styles.sailConfigValue, item.useEngine && styles.engineMode]}>
              {item.useEngine ? 'Engine' : (item.sailConfiguration || 'Main+Jib')}
            </Text>
          </View>
          {item.estimatedArrival && (
            <View style={styles.etaBox}>
              <Text style={styles.etaLabel}>ETA:</Text>
              <Text style={[styles.etaValue, !daylightCheck.isValid && styles.nightArrival]}>
                {new Date(item.estimatedArrival).toLocaleString()}
                {!daylightCheck.isValid && ' 🌙'}
              </Text>
            </View>
          )}
        </View>

        {/* Reefing Recommendation */}
        {!item.useEngine && details.windSpeed >= 15 && (() => {
          const { mainReef, headsailReef } = getReefingRecommendation(details.windSpeed);
          return (
            <View style={[styles.warningBox, { backgroundColor: details.windSpeed >= 25 ? '#FFCCCC' : details.windSpeed >= 20 ? '#FFE0B2' : '#FFF9C4' }]}>
              <Text style={styles.warningText}>
                ⛵ Reef: {mainReef.label} + {headsailReef.label} ({details.windSpeed.toFixed(0)} kts)
              </Text>
            </View>
          );
        })()}

        {/* Preventer Recommendation */}
        {item.usePreventer && (
          <View style={[styles.warningBox, { backgroundColor: '#FFF3E0', borderLeftWidth: 4, borderLeftColor: '#E65100' }]}>
            <Text style={[styles.warningText, { color: '#E65100', fontWeight: '700' }]}>
              🔗 USE PREVENTER
            </Text>
            <Text style={[styles.warningText, { color: '#BF360C', fontSize: 11, marginTop: 2 }]}>
              {item.preventerReason}
            </Text>
          </View>
        )}

        {/* Comfort routing (Mixed / Comfort mode tacking wider or gybing downwind) */}
        {item.routingNote ? (
          <View style={[styles.warningBox, { backgroundColor: '#E8F5E9', borderLeftWidth: 4, borderLeftColor: '#2E7D32' }]}>
            <Text style={[styles.warningText, { color: '#1B5E20', fontSize: 11 }]}>
              🧭 {item.routingNote}{item.comfortLevel ? ` · ride: ${item.comfortLevel}` : ''}
            </Text>
          </View>
        ) : null}

        {/* Warning for night arrival */}
        {!daylightCheck.isValid && 'message' in daylightCheck && (
          <View style={styles.warningBox}>
            <Text style={styles.warningText}>⚠️ {daylightCheck.message}</Text>
          </View>
        )}

        {/* Action buttons: symbol and word on each (v3.1.4) */}
        <View style={styles.waypointActions}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={(e) => { e.stopPropagation(); moveWaypoint(index, 'up'); }}
            disabled={index === 0}
            accessibilityLabel="Move waypoint up in the route order"
          >
            <Text style={[styles.actionButtonText, index === 0 && styles.actionButtonDisabled]} testID="waypoint-move-up">▲ Move Up</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionButton}
            onPress={(e) => { e.stopPropagation(); moveWaypoint(index, 'down'); }}
            disabled={index === currentRoute!.waypoints.length - 1}
            accessibilityLabel="Move waypoint down in the route order"
          >
            <Text style={[styles.actionButtonText, index === currentRoute!.waypoints.length - 1 && styles.actionButtonDisabled]} testID="waypoint-move-down">▼ Move Down</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.editButton]}
            onPress={(e) => { e.stopPropagation(); openWaypointModal(item); }}
            accessibilityLabel="Edit this waypoint's details"
          >
            <Text style={[styles.actionButtonText, styles.editButtonText]} testID="waypoint-edit">✏️ Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.deleteButton]}
            onPress={(e) => { e.stopPropagation(); deleteWaypoint(item.id); }}
            accessibilityLabel="Remove this waypoint from the route"
          >
            <Text style={[styles.actionButtonText, styles.deleteButtonText]} testID="waypoint-remove">🗑️ Remove</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  // Calculate route statistics
  const routeStats = calculateRouteStatistics(currentRoute);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Route Review & Edit</Text>
        <Text style={styles.headerSubtitle}>
          {currentRoute ? `Route: ${currentRoute.name}` : 'No active route'}
        </Text>
        {(() => {
          // Departure and arrival on one line (v3.1.4)
          const line = departureArrivalLine(currentRoute?.startDate, currentRoute?.waypoints?.[currentRoute.waypoints.length - 1]?.estimatedArrival);
          return line ? (
            <Text style={styles.headerSubtitle} testID="route-departure-arrival">
              {line}
            </Text>
          ) : null;
        })()}
      </View>

      {/* Route Statistics */}
      {currentRoute && currentRoute.waypoints.length > 0 && (
        <View style={styles.statsContainer}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Total Distance</Text>
            <Text style={styles.statValue}>{routeStats.totalDistance.toFixed(1)} nm</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Avg Wind</Text>
            <Text style={styles.statValue}>{routeStats.avgWind.toFixed(1)} kts</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Max Wind</Text>
            <Text style={styles.statValue}>{routeStats.maxWind.toFixed(1)} kts</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Avg Waves</Text>
            <Text style={styles.statValue}>{routeStats.avgWaves.toFixed(1)} m</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Max Waves</Text>
            <Text style={styles.statValue}>{routeStats.maxWaves.toFixed(1)} m</Text>
          </View>
        </View>
      )}

      {/* Action Buttons */}
      <View style={styles.actionBar}>
        <TouchableOpacity style={styles.primaryButton} onPress={() => openWaypointModal()} accessibilityLabel="Add a new waypoint to the route">
          <Text style={styles.buttonText}>+ Add Waypoint</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryButton} onPress={handleImportGPX} accessibilityLabel="Import waypoints from a GPX file">
          <Text style={styles.buttonText}>Import GPX</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowCompare(true)} accessibilityLabel="Compare Routes" testID="compare-routes">
          <Text style={styles.buttonText}>⚖ Compare Routes</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryButton, (!currentRoute || currentRoute.waypoints.length === 0) && styles.buttonDisabled]}
          onPress={handleExportRoute}
          disabled={!currentRoute || currentRoute.waypoints.length === 0}
          accessibilityLabel="Export the current route to a GPX file"
        >
          <Text style={styles.buttonText}>Export</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.saveProfileButton, (!currentRoute || currentRoute.waypoints.length === 0) && styles.buttonDisabled]}
          onPress={saveRouteToProfile}
          disabled={!currentRoute || currentRoute.waypoints.length === 0}
          accessibilityLabel="Save the planned route to your profile"
        >
          <Text style={styles.buttonText}>Save to Profile</Text>
        </TouchableOpacity>
      </View>

      {/* Waypoint List */}
      {currentRoute && currentRoute.waypoints.length > 0 ? (
        <FlatList
          data={currentRoute.waypoints}
          renderItem={renderWaypoint}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          // Sailing conditions and wind rose (moved from the Sailing tab, v3.1.4), above the waypoints
          ListHeaderComponent={<SailingConditionsPanel route={currentRoute} />}
        />
      ) : (
        <ScrollView>
          <SailingConditionsPanel route={currentRoute} />
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>🗺️</Text>
            <Text style={styles.emptyText}>No waypoints yet</Text>
            <Text style={styles.emptySubtext}>Add waypoints or import a GPX file to get started</Text>
          </View>
        </ScrollView>
      )}

      {/* Waypoint Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>
              {editingWaypoint ? 'Edit Waypoint' : 'Add Waypoint'}
            </Text>

            <ScrollView>
              <View style={styles.modalColumns}>
              <View style={styles.modalForm}>
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Name</Text>
                <TextInput
                  style={styles.formInput}
                  value={waypointName}
                  onChangeText={setWaypointName}
                  placeholder="Waypoint Name"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Latitude</Text>
                <TextInput
                  style={styles.formInput}
                  value={waypointLat}
                  onChangeText={setWaypointLat}
                  placeholder="e.g., 25.7617"
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Longitude</Text>
                <TextInput
                  style={styles.formInput}
                  value={waypointLon}
                  onChangeText={setWaypointLon}
                  placeholder="e.g., -80.1918"
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formGroup}>
                <View style={styles.switchRow}>
                  <Text style={styles.formLabel}>Use Engine</Text>
                  <TouchableOpacity
                    style={[styles.toggle, useEngine && styles.toggleActive]}
                    onPress={() => setUseEngine(!useEngine)}
                  >
                    <View style={[styles.toggleThumb, useEngine && styles.toggleThumbActive]} />
                  </TouchableOpacity>
                </View>
              </View>

              {!useEngine && (
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>Sail Configuration</Text>
                  {sailConfigurations.map((config) => (
                    <TouchableOpacity
                      key={config.id}
                      style={[
                        styles.sailOption,
                        selectedSailConfig === config.id && styles.sailOptionSelected
                      ]}
                      onPress={() => setSelectedSailConfig(config.id)}
                    >
                      <View style={styles.sailRadio}>
                        {selectedSailConfig === config.id && <View style={styles.sailRadioSelected} />}
                      </View>
                      <Text style={styles.sailLabel}>{config.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              </View>
              {/* Expected wind, heading and sails at this waypoint (v3.1.4) */}
              <WaypointForecastCard
                waypoints={currentRoute?.waypoints ?? []}
                latitude={waypointLat}
                longitude={waypointLon}
                previous={(() => {
                  const wps = currentRoute?.waypoints ?? [];
                  const i = editingWaypoint ? wps.findIndex((w) => w.id === editingWaypoint.id) : wps.length;
                  return i > 0 ? waypointPosition(wps[i - 1]) : null;
                })()}
              />
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton]}
                onPress={saveWaypoint}
              >
                <Text style={styles.saveButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <CompareRoutesModal visible={showCompare} onClose={() => setShowCompare(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  header: {
    backgroundColor: '#0066CC',
    padding: 20,
    paddingTop: 30,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#E3F2FD',
    marginTop: 5,
  },
  actionBar: {
    flexDirection: 'row',
    padding: 16,
    gap: 8,
  },
  primaryButton: {
    flex: 2,
    backgroundColor: '#4CAF50',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#00ACC1',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonDisabled: {
    backgroundColor: '#CCC',
  },
  saveProfileButton: {
    flex: 1,
    backgroundColor: '#FF9800',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  listContent: {
    padding: 16,
  },
  waypointCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  waypointHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  waypointNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#0066CC',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  waypointNumberText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  waypointInfo: {
    flex: 1,
  },
  waypointName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  waypointCoords: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  arrivedBadge: {
    backgroundColor: '#4CAF50',
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  arrivedText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  waypointDetails: {
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
    width: 60,
  },
  detailValue: {
    fontSize: 14,
    color: '#333',
    flex: 1,
  },
  engineMode: {
    color: '#FF6F00',
    fontWeight: 'bold',
  },
  nightArrival: {
    color: '#D32F2F',
    fontWeight: 'bold',
  },
  warningBox: {
    backgroundColor: '#FFF3E0',
    padding: 8,
    borderRadius: 4,
    marginBottom: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#FF9800',
  },
  warningText: {
    fontSize: 12,
    color: '#E65100',
  },
  waypointActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    flexGrow: 1,
    flexBasis: 100,
    backgroundColor: '#E3F2FD',
    padding: 10,
    borderRadius: 4,
    alignItems: 'center',
  },
  editButton: {
    backgroundColor: '#FFF3E0',
  },
  deleteButton: {
    backgroundColor: '#FFEBEE',
  },
  actionButtonText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  editButtonText: {
    color: '#E65100',
  },
  deleteButtonText: {
    color: '#C62828',
  },
  actionButtonDisabled: {
    color: '#CCC',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalColumns: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' },
  modalForm: { flexGrow: 1, flexShrink: 1, flexBasis: 260 },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 20,
  },
  formGroup: {
    marginBottom: 16,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  formInput: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toggle: {
    width: 50,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#CCC',
    padding: 3,
  },
  toggleActive: {
    backgroundColor: '#4CAF50',
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
  },
  toggleThumbActive: {
    marginLeft: 22,
  },
  sailOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    marginBottom: 8,
  },
  sailOptionSelected: {
    borderColor: '#0066CC',
    backgroundColor: '#E3F2FD',
  },
  sailRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#0066CC',
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sailRadioSelected: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#0066CC',
  },
  sailLabel: {
    fontSize: 14,
    color: '#333',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#F5F5F5',
    borderWidth: 1,
    borderColor: '#DDD',
  },
  saveButton: {
    backgroundColor: '#0066CC',
  },
  cancelButtonText: {
    color: '#666',
    fontWeight: 'bold',
    fontSize: 16,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  // New styles for detailed waypoint grid
  waypointCardWarning: {
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  modeIndicator: {
    fontSize: 20,
    marginLeft: 8,
  },
  engineIndicator: {
    opacity: 1,
  },
  sailIndicator: {
    opacity: 1,
  },
  dataGrid: {
    marginTop: 12,
    marginBottom: 8,
  },
  dataRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  dataCell: {
    flex: 1,
    paddingHorizontal: 4,
  },
  dataCellLabel: {
    fontSize: 10,
    color: '#888',
    marginBottom: 2,
  },
  dataCellValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#333',
  },
  waypointFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EEE',
    marginBottom: 8,
  },
  sailConfigBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  sailConfigLabel: {
    fontSize: 12,
    color: '#666',
    marginRight: 4,
  },
  sailConfigValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  etaBox: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  etaLabel: {
    fontSize: 12,
    color: '#666',
    marginRight: 4,
  },
  etaValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#333',
  },
  // Route statistics styles
  statsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 8,
    padding: 12,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
    gap: 8,
  },
  statBox: {
    flex: 1,
    minWidth: '18%',
    backgroundColor: '#F5F7FA',
    padding: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 10,
    color: '#666',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0066CC',
  },
});

export default RouteScreenEnhanced;
