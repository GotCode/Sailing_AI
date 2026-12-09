// Enhanced Sailing Screen with Route Planning, Weather Fetch, and Professional UI
// This is the redesigned version with all requested features

import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
  Linking,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import {
  SailingMode,
  GPSCoordinates,
  RouteCorridorWeather,
  RoutePlanningConfig,
  Waypoint,
  Route,
} from '../types/sailing';
import { calculateBearing, calculateDistance, recommendSailConfiguration } from '../utils/sailingCalculations';
import { useMagneticVariation } from '../services/magneticVariation';
import { getReefingRecommendation } from '../data/lagoon440Polar';
import { getWindyService } from '../services/windyService';
import { planRoute, fetchRouteCorridorWeather, replanRouteForStorm } from '../services/routePlanningService';
import SailConfigDisplay from '../components/SailConfigDisplay';
import ErrorPanel from '../components/ErrorPanel';
import SailingRose from '../components/SailingRose';
import RouteMapView from '../components/RouteMapView';
import SavedRoutesModal from '../components/SavedRoutesModal';
import { deleteRoute as removeStoredRoute, onRoutesChanged } from '../services/routeStore';
import { getActivePolar } from '../services/polarCloud';
import * as DocumentPicker from 'expo-document-picker';
import PassagePlanPanel from '../components/PassagePlanPanel';
import PassagePlanSummaryCard from '../components/PassagePlanSummaryCard';
import InnerTabs, { ButtonRow, GroupBox } from '../components/InnerTabs';
import { reportError, reportStatus, classifyAlertTitle } from '../services/statusBus';
import { getChecklist, loadChecklist, setChecklist as storeChecklist, subscribeChecklist } from '../services/checklistStore';
import { recommendArrival } from '../utils/arrivalRecommendation';
import { DISCLAIMER_PLAN_NOTE } from '../data/disclaimer';
import { getWeatherMode, setWeatherMode, subscribeWeatherMode, loadWeatherMode, WeatherMode, WEATHER_MODE_LABELS } from '../services/weatherMode';
import { loadNoaaGribSettings, NoaaGribSettings, DEFAULT_NOAA_GRIB_SETTINGS } from '../services/noaaGribSettings';
import { formatBytes, gribHoursForPassage, planNoaaGrib, RESOLUTION_LABELS } from '@sailing-ai/shared';
import { routeGribArea } from '../services/gfsGribDownload';
import { opLog } from '../services/operationLog';
import { addPlannedPassage } from '../services/plannedPassages';
import { forecastLabel } from '../utils/routeComparison';
import { DEFAULT_PASSAGE_SETTINGS, loadPassageSettings, PassageSettings } from '../services/passageSettings';
import { formatGribFailure, GribDownloadError, GribFailureExplanation } from '../utils/gribDownloadErrors';
import { circleDateLabel, routeWeatherTimeline, windColor } from '../utils/routeWeatherTimeline';
import { clearGrib, ensureGribLoaded, getGribSummary, GribSummary, loadGribBytes } from '../services/gribStore';
import { downloadRouteGrib } from '../services/gfsGribDownload';
import { WEATHER_SOURCE_LABELS, WeatherSourceId } from '../services/weatherSource';
import { readPickedBytes } from '../utils/pickedFile';
import { describePlanB, formatPlanBPorts, parsePlanBPorts } from '../utils/planB';
import { checklistFor, checklistWarning } from '../utils/preDepartureChecklist';
import {
  EXAMPLE_DESTINATION,
  EXAMPLE_DISCLAIMER,
  EXAMPLE_PLAN_B_PORTS,
  EXAMPLE_START,
} from '../data/exampleRoutes';
import { ChecklistItem } from '../types/sailing';

const ONBOARDING_EXAMPLE_SEEN = 'onboarding_example_seen';

/** "YYYY-MM-DD HH:MM" (UTC) -> Date, or null */
function parseUtcDateTime(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return Number.isNaN(d.getTime()) ? null : d;
}
import { useCompassHeading } from '../hooks/useCompassHeading';
import { MS_TO_KNOTS, selectBoatHeading } from '../utils/compass';
import { useAuth } from '../contexts/AuthContext';
import { simulationService, SimulatedWeather, StormAlert } from '../services/simulationService';
import { getWeatherMonitoringService, WeatherAlert } from '../services/weatherMonitoringService';
import {
  validateWindSpeed,
  validateTWA,
  validateLatitude,
  validateLongitude,
  sanitizeNumericInput,
} from '../utils/validation';
import { parseLocationInput, getCoordinateFormatExamples, formatCoordsDM } from '../utils/coordinateParser';
import { ARRIVAL_TIME_WINDOW_STORAGE } from './SettingsScreen';
import {
  useResponsiveDimensions,
  selectByDevice,
  responsiveValues,
  DeviceType,
} from '../utils/responsiveDesign';
import { getGoogleMapsService } from '../services/googleMapsService';
import { publishPosition } from '../services/positionBus';

const SailingScreenEnhanced: React.FC = () => {
  const dims = useResponsiveDimensions();
  const { user } = useAuth();
  const navigation = useNavigation();

  // ===== Route Planning Inputs (now single field for lat,lon or location name) =====
  const [startPoint, setStartPoint] = useState<GPSCoordinates>({ latitude: 0, longitude: 0 });
  const [destination, setDestination] = useState<GPSCoordinates>({ latitude: 0, longitude: 0 });
  const [startInput, setStartInput] = useState('');
  const [destInput, setDestInput] = useState('');
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]); // YYYY-MM-DD
  // Passage plan inputs (G-24, G-25), offline weather (G-21, G-27), checklist (G-26)
  const [arriveByInput, setArriveByInput] = useState('');
  // Buffer time and recommendation settings come from Settings → Passage settings (v3.0 #5)
  const [passageSettings, setPassageSettings] = useState<PassageSettings>(DEFAULT_PASSAGE_SETTINGS);
  const bufferPctInput = String(passageSettings.bufferPct);
  // The Arrive by field follows the recommendation until the user types their own time (v3.0 #4)
  const lastRecommendedArriveBy = useRef('');
  const [gribError, setGribError] = useState<GribFailureExplanation | null>(null);
  const [innerTab, setInnerTab] = useState('plan');
  const [planBText, setPlanBText] = useState('');
  const [gribSummary, setGribSummary] = useState<GribSummary | null>(null);
  const [gribBusy, setGribBusy] = useState(false);
  // Ticked off on the Passage tab (v3.0 #2A); kept with the planned route
  const [checklist, setChecklistState] = useState<ChecklistItem[]>(() => getChecklist());
  const [showOnboarding, setShowOnboarding] = useState(false);
  // "Weather Source:" Online (default) or GRIB (v3.1 #3), and the NOAA GRIB filter (v3.1 #9)
  const [weatherMode, setWeatherModeState] = useState<WeatherMode>(getWeatherMode());
  const [noaaGrib, setNoaaGrib] = useState<NoaaGribSettings>(DEFAULT_NOAA_GRIB_SETTINGS);

  // ===== Sailing Mode (Radio Buttons) =====
  const [sailingMode, setSailingMode] = useState<SailingMode>(SailingMode.MIXED);

  // ===== Current Position (GPS) =====
  const [currentPosition, setCurrentPosition] = useState<GPSCoordinates>({ latitude: 0, longitude: 0 });
  const [locationEnabled, setLocationEnabled] = useState(false);

  // ===== Wind Data =====
  const [windSpeed, setWindSpeed] = useState('10');
  const [trueWindAngle, setTrueWindAngle] = useState('90');

  // ===== Weather Corridor Data =====
  const [corridorWeather, setCorridorWeather] = useState<RouteCorridorWeather | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [weatherBytesFetched, setWeatherBytesFetched] = useState(0);
  // When the forecast was fetched: part of the route's forecast name (v3.1 #10)
  const [weatherFetchedAt, setWeatherFetchedAt] = useState<Date | null>(null);

  // ===== Planned Route =====
  const [plannedRoute, setPlannedRoute] = useState<Route | null>(null);
  const [showWaypointsModal, setShowWaypointsModal] = useState(false);

  // ===== Saved Routes =====
  const [savedRoutes, setSavedRoutes] = useState<Route[]>([]);
  const [showSavedRoutesModal, setShowSavedRoutesModal] = useState(false);

  // ===== Sail Recommendation =====
  const [sailRecommendation, setSailRecommendation] = useState<any>(null);

  // ===== Error Handling =====
  const [error, setErrorState] = useState<string | null>(null);
  // Every error also goes to the status bar at the bottom (v3.0 #6)
  const setError = (message: string | null) => {
    setErrorState(message);
    if (message) reportError('Sailing', message);
  };

  // ===== Status Bar =====
  const [statusMessage, setStatusMessage] = useState('Ready');

  // ===== Simulation State =====
  const [simulationRunning, setSimulationRunning] = useState(false);
  const [simulationCompleted, setSimulationCompleted] = useState(false);
  const [simulationHour, setSimulationHour] = useState(0);
  const [simulatedWeather, setSimulatedWeather] = useState<SimulatedWeather | null>(null);
  const [stormAlerts, setStormAlerts] = useState<StormAlert[]>([]);

  // ===== Map Button State =====
  const [mapButtonMode, setMapButtonMode] = useState<'start' | 'destination'>('start');

  // ===== Real GPS Tracking State =====
  const [trackingRunning, setTrackingRunning] = useState(false);
  const [trackingPosition, setTrackingPosition] = useState<GPSCoordinates | null>(null);
  // Boat heading while tracking: GPS course when moving, compass below 1 kt (gap G-14)
  const [gpsMotion, setGpsMotion] = useState<{ course: number | null; speedKts: number | null }>({ course: null, speedKts: null });
  // The simulated boat (demo) for Passage Auto Logging; real GPS fixes are published by tracking
  useEffect(() => {
    const p = simulationRunning ? simulatedWeather?.boatPosition : undefined;
    if (p) publishPosition({ position: p, sogKts: null, headingDeg: simulatedWeather?.boatHeading ?? null, source: 'simulation', at: new Date() });
  }, [simulationRunning, simulatedWeather]);
  // The device compass reads magnetic: the variation from Settings makes it true
  const magneticVariation = useMagneticVariation();
  const compassHeading = useCompassHeading(trackingRunning, magneticVariation ?? 0);
  const boatHeadingReading = selectBoatHeading({
    gpsCourse: gpsMotion.course,
    gpsSpeedKts: gpsMotion.speedKts,
    compassHeading,
  });
  const trackingSubscriptionRef = useRef<any>(null);

  // ===== Storm Reroute State =====
  const [showRerouteDialog, setShowRerouteDialog] = useState(false);
  const [pendingReroute, setPendingReroute] = useState<Route | null>(null);
  const [rerouteDeviationHours, setRerouteDeviationHours] = useState(0);
  const [rerouteAlertSummary, setRerouteAlertSummary] = useState('');
  const [stormHandlingAlerts, setStormHandlingAlerts] = useState<WeatherAlert[]>([]);
  const [showStormAlert, setShowStormAlert] = useState(false);

  // ===== Date Picker State =====
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [pickerYear, setPickerYear] = useState(new Date().getFullYear());
  const [pickerMonth, setPickerMonth] = useState(new Date().getMonth() + 1);
  const [pickerDay, setPickerDay] = useState(new Date().getDate());

  // ===== Weather Alert State =====
  const [showWeatherAlert, setShowWeatherAlert] = useState(false);
  const [currentWeatherAlert, setCurrentWeatherAlert] = useState<any>(null);
  const weatherAlertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ===== Auto-close weather alert after 30 seconds =====
  useEffect(() => {
    if (showWeatherAlert) {
      // Clear any existing timer
      if (weatherAlertTimerRef.current) {
        clearTimeout(weatherAlertTimerRef.current);
      }
      // Set new 30-second timer
      weatherAlertTimerRef.current = setTimeout(() => {
        setShowWeatherAlert(false);
        setCurrentWeatherAlert(null);
      }, 30000);
    }

    return () => {
      if (weatherAlertTimerRef.current) {
        clearTimeout(weatherAlertTimerRef.current);
      }
    };
  }, [showWeatherAlert]);

  // ===== Update navigation title with status message =====
  // Status messages go to the status bar at the bottom of the app (v3.0 #6); errors are
  // reported there by setError and the alerts, so they are not repeated here
  useEffect(() => {
    if (!statusMessage || statusMessage === 'Ready') return;
    const level = classifyAlertTitle(statusMessage);
    if (level !== 'error') reportStatus(level, 'Sailing', statusMessage);
  }, [statusMessage]);

  // Pre-departure checklist shared with the Passage tab
  useEffect(() => {
    loadChecklist();
    return subscribeChecklist((items) => {
      setChecklistState(items);
      setPlannedRoute((r) => (r && r.checklist !== items ? { ...r, checklist: items } : r));
    });
  }, []);

  // Passage settings may change on the Settings tab: reload them when coming back
  useFocusEffect(
    useCallback(() => {
      loadPassageSettings().then(setPassageSettings);
      loadNoaaGribSettings().then(setNoaaGrib);
    }, [])
  );

  useEffect(() => {
    loadWeatherMode();
    return subscribeWeatherMode(setWeatherModeState);
  }, []);

  const changeWeatherMode = (m: WeatherMode) => {
    if (m === weatherMode) return;
    setWeatherMode(m);
    setCorridorWeather(null); // fetched with the other source: fetch again
    opLog('weather', `Weather Source set to ${WEATHER_MODE_LABELS[m]}`);
    reportStatus('info', 'Weather Source', m === 'grib' ? 'GRIB: forecasts only from the GRIB file on this device' : 'Online: Windy or Open-Meteo');
  };

  // Start / end points are parsed as they are typed, so the Arrive by recommendation follows them
  useEffect(() => {
    const text = startInput.trim();
    if (!text) return;
    const timer = setTimeout(async () => {
      const p = await parseLocationInput(text).catch(() => null);
      if (p) setStartPoint(p);
    }, 700);
    return () => clearTimeout(timer);
  }, [startInput]);
  useEffect(() => {
    const text = destInput.trim();
    if (!text) return;
    const timer = setTimeout(async () => {
      const p = await parseLocationInput(text).catch(() => null);
      if (p) setDestination(p);
    }, 700);
    return () => clearTimeout(timer);
  }, [destInput]);

  // Recommended Arrive by: 07:00 UTC (Settings) after the most days the passage needs, and the
  // departure from the start point that gets there with the buffer in hand (v3.0 #4)
  const arrivalRecommendation = useMemo(
    () =>
      recommendArrival({
        start: startPoint,
        destination,
        departureDate: startDate,
        planningSpeedKts: passageSettings.planningSpeedKts,
        bufferPct: passageSettings.bufferPct,
        arrivalHourUtc: passageSettings.arrivalHourUtc,
      }),
    [startPoint, destination, startDate, passageSettings]
  );
  useEffect(() => {
    if (!arrivalRecommendation) return;
    const followsRecommendation = !arriveByInput.trim() || arriveByInput === lastRecommendedArriveBy.current;
    lastRecommendedArriveBy.current = arrivalRecommendation.arriveByText;
    if (followsRecommendation) setArriveByInput(arrivalRecommendation.arriveByText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivalRecommendation]);
  const useRecommendedArriveBy = () => {
    if (!arrivalRecommendation) return;
    lastRecommendedArriveBy.current = arrivalRecommendation.arriveByText;
    setArriveByInput(arrivalRecommendation.arriveByText);
  };

  // ===== Load saved routes on mount, and reload when a cloud sync brings in changes =====
  useEffect(() => {
    loadSavedRoutes();
    return onRoutesChanged(() => {
      loadSavedRoutes();
    });
  }, []);

  // ===== Cleanup simulation on unmount =====
  useEffect(() => {
    return () => {
      if (simulationRunning) {
        simulationService.stop();
      }
    };
  }, [simulationRunning]);

  const loadSavedRoutes = async () => {
    try {
      const stored = await AsyncStorage.getItem(`routes_${user?.id || 'guest'}`);
      if (stored) {
        const routes: Route[] = JSON.parse(stored);
        // Sort routes newest to oldest by createdAt or updatedAt
        routes.sort((a, b) => {
          const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
          const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
          return dateB - dateA; // Descending order (newest first)
        });
        setSavedRoutes(routes);
      }
    } catch (err) {
      reportError('Saved routes', err);
    }
  };

  // Offline GRIB kept on the device, and the first-run example offer
  useEffect(() => {
    ensureGribLoaded().then(() => setGribSummary(getGribSummary()));
    AsyncStorage.getItem(ONBOARDING_EXAMPLE_SEEN).then((seen) => setShowOnboarding(!seen));
  }, []);

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    AsyncStorage.setItem(ONBOARDING_EXAMPLE_SEEN, 'true');
  };

  /** Onboarding: fill the planner with the Copenhagen -> Oslo example passage */
  const loadExamplePassage = () => {
    dismissOnboarding();
    setStartInput(`${EXAMPLE_START.latitude}, ${EXAMPLE_START.longitude}`);
    setDestInput(`${EXAMPLE_DESTINATION.latitude}, ${EXAMPLE_DESTINATION.longitude}`);
    setStartPoint({ latitude: EXAMPLE_START.latitude, longitude: EXAMPLE_START.longitude });
    setDestination({ latitude: EXAMPLE_DESTINATION.latitude, longitude: EXAMPLE_DESTINATION.longitude });
    setPlanBText(formatPlanBPorts(EXAMPLE_PLAN_B_PORTS));
    const tomorrow = new Date(Date.now() + 24 * 3600000);
    setStartDate(tomorrow.toISOString().split('T')[0]);
    // Arrive by follows the recommendation for the example
    setArriveByInput('');
    lastRecommendedArriveBy.current = '';
    setCorridorWeather(null);
    setPlannedRoute(null);
    setStatusMessage('Example loaded: Copenhagen → Oslo');
    Alert.alert(
      'Example: Copenhagen → Oslo',
      `${EXAMPLE_START.name} to ${EXAMPLE_DESTINATION.name}, with Plan B ports at Helsingør, Gothenburg, Skagen and Strömstad.\n\n` +
        'Next: tap "Fetch Weather", then "Auto Create Passage Route". The Route tab can load the full example with waypoints through the Kattegat and Oslofjord.\n\n' +
        EXAMPLE_DISCLAIMER
    );
  };

  const planBPortsFromInput = () => {
    const { ports, invalid } = parsePlanBPorts(planBText);
    if (invalid.length > 0) {
      Alert.alert('Plan B ports', `These lines were not understood and are left out:\n• ${invalid.join('\n• ')}`);
    }
    return ports;
  };

  const handleImportGrib = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return;
      setGribBusy(true);
      const asset = result.assets[0];
      const bytes = await readPickedBytes(asset as any);
      const summary = await loadGribBytes(bytes, asset.name ?? 'GRIB file', 'file');
      setGribSummary(summary);
      setCorridorWeather(null);
      Alert.alert(
        'GRIB loaded',
        `${summary.steps} forecast steps, ${summary.firstTime.slice(0, 16).replace('T', ' ')} to ${summary.lastTime.slice(0, 16).replace('T', ' ')} UTC` +
          `${summary.hasWaves ? ', with waves' : ''}. Planning and weather monitoring use it with no network.` +
          (summary.persisted ? '' : '\n\nThe file is too large to keep: it will be gone when the app restarts.')
      );
    } catch (e) {
      Alert.alert('GRIB import failed', `${(e as Error).message}\n\nThe file must be a GRIB1 or GRIB2 file with 10 m wind (UGRD/VGRD), for example from Saildocs, LuckGrib or XyGrib.`);
    } finally {
      setGribBusy(false);
    }
  };

  // Forecast hours for the GRIB: from now to the end of the passage plus the extra day(s) (v3.1 #9)
  const gribHours = gribHoursForPassage({
    now: new Date(),
    departure: plannedRoute?.passagePlan?.departure ? new Date(plannedRoute.passagePlan.departure) : arrivalRecommendation?.departure ?? null,
    passageHours: plannedRoute?.passagePlan?.passageHours ?? arrivalRecommendation?.passageHours ?? 48,
    extraDays: noaaGrib.extraDays,
  });
  const gribArea = (() => {
    const pts = [startPoint, destination].filter((p) => p.latitude !== 0 || p.longitude !== 0);
    if (pts.length < 2) return undefined;
    try {
      return routeGribArea(pts);
    } catch {
      return undefined;
    }
  })();
  const gribPlanPreview = gribArea
    ? planNoaaGrib(gribArea, gribHours, new Date(), { variables: noaaGrib.variables, resolution: noaaGrib.resolution, maxBytes: noaaGrib.maxMb * 1024 * 1024 })
    : null;
  const gribDownloadDescription = gribPlanPreview
    ? `NOAA GFS ${RESOLUTION_LABELS[gribPlanPreview.resolution]}, ${gribHours} h (passage + ${noaaGrib.extraDays} day${noaaGrib.extraDays === 1 ? '' : 's'}), ` +
      `${gribPlanPreview.variables.join(', ')}, about ${formatBytes(gribPlanPreview.estimatedBytes)} — ` +
      `${noaaGrib.via === 'direct' ? 'straight from NOAA' : 'through the Sailing AI server'} (Settings → NOAA GRIB).`
    : undefined;

  const handleDownloadGrib = async () => {
    const start = startPoint.latitude !== 0 || startPoint.longitude !== 0 ? startPoint : await parseLocationInput(startInput);
    const dest = destination.latitude !== 0 || destination.longitude !== 0 ? destination : await parseLocationInput(destInput);
    if (!start || !dest) {
      Alert.alert('Start and destination needed', 'Enter the start and end points first: the GRIB covers the route plus 200 nm.');
      return;
    }
    const ports = parsePlanBPorts(planBText).ports.map((p) => ({ latitude: p.latitude, longitude: p.longitude }));
    setGribBusy(true);
    setGribError(null);
    setStatusMessage('Downloading NOAA GFS GRIB...');
    try {
      opLog('grib', 'Download GRIB for route', gribDownloadDescription);
      const { summary, plan } = await downloadRouteGrib([start, dest, ...ports], {
        hours: gribHours,
        variables: noaaGrib.variables,
        resolution: noaaGrib.resolution,
        maxBytes: noaaGrib.maxMb * 1024 * 1024,
        via: noaaGrib.via,
      });
      setGribSummary(summary);
      setCorridorWeather(null);
      setStatusMessage('GRIB downloaded');
      opLog('grib', 'GRIB downloaded', `${summary.name}: ${summary.steps} steps, ${RESOLUTION_LABELS[plan.resolution]}, ${plan.hours} h`);
      Alert.alert(
        'GRIB downloaded',
        `${summary.name}: ${summary.steps} steps to ${summary.lastTime.slice(0, 16).replace('T', ' ')} UTC${summary.hasWaves ? ', with waves' : ''}. Kept on this device for offline use.` +
          (summary.persisted ? '' : '\n\nThe file is larger than can be kept after a restart: lower the size or resolution in Settings → NOAA GRIB.')
      );
    } catch (e) {
      // Explain in detail what went wrong and what to do (v3.0 #7)
      const explanation =
        e instanceof GribDownloadError
          ? e.explanation
          : new GribDownloadError({ cause: e }).explanation;
      setGribError(explanation);
      setStatusMessage('GRIB download failed');
      opLog('grib', 'GRIB download failed', explanation.title);
      // The alert is also shown in the status bar, with the full explanation as its detail
      Alert.alert(explanation.title, formatGribFailure(explanation));
    } finally {
      setGribBusy(false);
    }
  };

  const handleClearGrib = async () => {
    await clearGrib();
    setGribSummary(null);
    setCorridorWeather(null);
  };


  const loadRouteFromProfile = (route: Route) => {
    if (route.waypoints.length >= 2) {
      const start = route.waypoints[0];
      const end = route.waypoints[route.waypoints.length - 1];
      setStartInput(`${start.coordinates.latitude.toFixed(6)}, ${start.coordinates.longitude.toFixed(6)}`);
      setDestInput(`${end.coordinates.latitude.toFixed(6)}, ${end.coordinates.longitude.toFixed(6)}`);
      setStartPoint(start.coordinates);
      setDestination(end.coordinates);
      setPlannedRoute(route);
      setPlanBText(formatPlanBPorts(route.passagePlan?.planBPorts ?? []));
      storeChecklist(checklistFor(route));
      setShowSavedRoutesModal(false);
      setStatusMessage(`Route "${route.name}" loaded`);
    }
  };

  const deleteRouteFromProfile = async (routeIndex: number) => {
    const routeName = savedRoutes[routeIndex].name;
    Alert.alert(
      'Delete Route',
      `Are you sure you want to delete "${routeName}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeStoredRoute(user?.id || 'guest', savedRoutes[routeIndex].id);
              setSavedRoutes(savedRoutes.filter((_, index) => index !== routeIndex));
              setStatusMessage(`Route "${routeName}" deleted`);
            } catch (err) {
              Alert.alert('Error', 'Failed to delete route.');
            }
          },
        },
      ]
    );
  };

  // ===== Estimate Tide Based on Time (simplified lunar cycle) =====
  const getTideEstimate = (date: Date): string => {
    const hour = date.getHours();
    const lunarDay = Math.floor((date.getTime() / (1000 * 60 * 60 * 24)) % 29.53);

    // Simplified tidal pattern based on lunar day and hour
    const tidePhase = ((lunarDay * 2 + hour / 6) % 4);

    if (tidePhase < 1) return 'Rising → High';
    if (tidePhase < 2) return 'High → Falling';
    if (tidePhase < 3) return 'Falling → Low';
    return 'Low → Rising';
  };

  // ===== Calculate Route Distance (Haversine) =====
  const calculateRouteDistance = (start: GPSCoordinates, end: GPSCoordinates): number => {
    const R = 3440.065; // Earth radius in nautical miles
    const dLat = (end.latitude - start.latitude) * Math.PI / 180;
    const dLon = (end.longitude - start.longitude) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(start.latitude * Math.PI / 180) * Math.cos(end.latitude * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const reverseRoute = () => {
    const tempInput = startInput;
    const tempPoint = startPoint;
    setStartInput(destInput);
    setDestInput(tempInput);
    setStartPoint(destination);
    setDestination(tempPoint);

    if (plannedRoute) {
      const reversedWaypoints = [...plannedRoute.waypoints].reverse();
      setPlannedRoute({
        ...plannedRoute,
        name: `${plannedRoute.name} (Reversed)`,
        waypoints: reversedWaypoints,
      });
    }
    setStatusMessage('Route reversed');
  };

  // ===== Stop Simulation =====
  const stopSimulation = () => {
    simulationService.stop();
    setSimulationRunning(false);
    setStormAlerts([]);
    getWeatherMonitoringService().clearAlerts();
    setStatusMessage('Simulation stopped');
  };

  // ===== Handle Storm Reroute Confirmation =====
  const handleRerouteConfirm = (accepted: boolean) => {
    setShowRerouteDialog(false);
    if (accepted && pendingReroute) {
      setPlannedRoute(pendingReroute);
      setStatusMessage('Route updated to avoid storm');
      Alert.alert(
        'Route Updated',
        'New waypoints have been added to navigate around the weather system.',
        [{ text: 'View Route', onPress: () => setShowWaypointsModal(true) }]
      );
    } else {
      setStatusMessage('Continuing on original route');
      Alert.alert(
        'Route Unchanged',
        'Continuing on original route. Please monitor weather conditions carefully.',
        [{ text: 'OK' }]
      );
    }
    setPendingReroute(null);
  };

  // ===== Simulation Mode =====
  // Uses current route if available, otherwise creates default Bermuda to Nassau route
  const loadSimulationRoute = async () => {
    // Stop any existing simulation
    if (simulationRunning) {
      stopSimulation();
      return;
    }

    // Reset completed state when starting new simulation
    setSimulationCompleted(false);

    let simulationRoute: Route;

    // Check if we have a current route to use
    if (plannedRoute && plannedRoute.waypoints.length >= 2) {
      // Use existing planned route
      simulationRoute = {
        ...plannedRoute,
        id: `sim-${Date.now()}`,
        name: `${plannedRoute.name} (Simulation)`,
      };
    } else if (startPoint.latitude !== 0 && destination.latitude !== 0) {
      // Use current start/destination inputs
      const totalDist = calculateRouteDistance(startPoint, destination);
      simulationRoute = {
        id: `sim-${Date.now()}`,
        name: 'Custom Route Simulation',
        waypoints: [
          {
            id: 'wp-1',
            name: 'Start',
            latitude: startPoint.latitude,
            longitude: startPoint.longitude,
            coordinates: startPoint,
            order: 1,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now()),
          },
          {
            id: 'wp-2',
            name: 'Destination',
            latitude: destination.latitude,
            longitude: destination.longitude,
            coordinates: destination,
            order: 2,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now() + 48 * 60 * 60 * 1000),
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    } else {
      // Default: Bermuda to Nassau, Bahamas (~500 NM)
      const bermuda = { latitude: 32.2949, longitude: -64.7814 };
      const nassau = { latitude: 25.0343, longitude: -77.3963 };

      setStartInput(`${bermuda.latitude.toFixed(6)}, ${bermuda.longitude.toFixed(6)}`);
      setStartPoint(bermuda);
      setDestInput(`${nassau.latitude.toFixed(6)}, ${nassau.longitude.toFixed(6)}`);
      setDestination(nassau);

      simulationRoute = {
        id: `sim-${Date.now()}`,
        name: 'Bermuda to Nassau Simulation',
        waypoints: [
          {
            id: 'wp-1',
            name: 'Bermuda (Start)',
            latitude: bermuda.latitude,
            longitude: bermuda.longitude,
            coordinates: bermuda,
            order: 1,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now()),
          },
          {
            id: 'wp-2',
            name: 'Waypoint 1',
            latitude: 30.5,
            longitude: -68.0,
            coordinates: { latitude: 30.5, longitude: -68.0 },
            order: 2,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
          {
            id: 'wp-3',
            name: 'Waypoint 2',
            latitude: 28.5,
            longitude: -71.0,
            coordinates: { latitude: 28.5, longitude: -71.0 },
            order: 3,
            arrived: false,
            sailConfiguration: 'Genoa + 1st Reef',
            useEngine: false,
            estimatedArrival: new Date(Date.now() + 48 * 60 * 60 * 1000),
          },
          {
            id: 'wp-4',
            name: 'Waypoint 3',
            latitude: 26.5,
            longitude: -74.0,
            coordinates: { latitude: 26.5, longitude: -74.0 },
            order: 4,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
          {
            id: 'wp-5',
            name: 'Nassau (End)',
            latitude: nassau.latitude,
            longitude: nassau.longitude,
            coordinates: nassau,
            order: 5,
            arrived: false,
            sailConfiguration: 'Genoa + Full Main',
            useEngine: false,
            estimatedArrival: new Date(Date.now() + 96 * 60 * 60 * 1000),
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }

    // Set realistic wind conditions
    setWindSpeed('15');
    setTrueWindAngle('120');
    setSailingMode(SailingMode.MIXED);

    setPlannedRoute(simulationRoute);

    // Start simulation with callbacks
    simulationService.start(simulationRoute, {
      onWeatherUpdate: (weather: SimulatedWeather) => {
        setSimulatedWeather(weather);
        setSimulationHour(weather.hour);
        setWindSpeed(weather.windSpeed.toString());

        // Update status with simulation time
        const day = Math.floor(weather.hour / 24) + 1;
        const hourOfDay = weather.hour % 24;
        setStatusMessage(`Simulation: Day ${day}, ${hourOfDay}:00 - Wind ${weather.windSpeed} kts, Waves ${weather.waveHeight}m`);

        // Check if simulation is complete (boat reached last waypoint)
        if (weather.currentWaypointIndex !== undefined &&
            weather.currentWaypointIndex >= simulationRoute.waypoints.length - 1) {
          // Simulation complete - stop and wait for user to restart
          simulationService.stop();
          setSimulationRunning(false);
          setSimulationCompleted(true);
          setStatusMessage('Simulation complete - Arrived at destination');
        }
      },
      onStormAlert: (alert: StormAlert) => {
        setStormAlerts(prev => [...prev, alert]);

        // Add to weather monitoring service for notifications
        const monitoringService = getWeatherMonitoringService();
        monitoringService.addSimulatedAlert(alert);

        // Show weather alert popup with GPS location and 30-second auto-close
        setCurrentWeatherAlert(alert);
        setShowWeatherAlert(true);
      },
      onRouteDeviation: (newRoute: Route) => {
        // Store pending reroute and show Y/N dialog
        setPendingReroute(newRoute);
        setShowRerouteDialog(true);
      },
    });

    setSimulationRunning(true);
    setStatusMessage('Simulation started: Bermuda → Nassau');

    // Check if weather monitoring is enabled and send initial notification
    const monitoringService = getWeatherMonitoringService();
    if (monitoringService.isMonitoring()) {
      // Create an initial notification that monitoring has started with the simulation
      const initialAlert = {
        id: `sim-start-${Date.now()}`,
        type: 'info',
        severity: 'low',
        title: 'Weather Monitoring Active',
        message: 'Weather monitoring is now active for your simulation route. You will receive alerts for weather changes and conditions.',
        timestamp: new Date(),
        location: simulationRoute.waypoints[0].coordinates,
        acknowledged: false,
      };
      monitoringService.addSimulatedAlert(initialAlert);
    }

    Alert.alert(
      'Simulation Started',
      'Atlantic Route: Bermuda → Nassau, Bahamas\n\n' +
      '• Distance: ~500 NM\n' +
      '• Time scale: 5 seconds = 12 hours\n' +
      '• Weather changes will be simulated\n' +
      '• Storm alerts will trigger route deviations\n\n' +
      'Watch the status bar for weather updates and alerts.',
      [{ text: 'OK', style: 'default' }]
    );
  };

  // ===== Start Realtime GPS Tracking =====
  const startRealTracking = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Location permission is required for realtime GPS tracking.');
        return;
      }

      setTrackingRunning(true);
      setStatusMessage('Realtime GPS Tracking started');

      // Start watching position
      trackingSubscriptionRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 5000, // Update every 5 seconds
          distanceInterval: 10, // Or when moved 10 meters
        },
        (location) => {
          const newPosition: GPSCoordinates = {
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
          };
          setTrackingPosition(newPosition);
          setCurrentPosition(newPosition);
          // Passage Auto Logging uses it when it cannot read the GPS itself (v3.1.3)
          publishPosition({
            position: newPosition,
            sogKts: location.coords.speed != null && location.coords.speed >= 0 ? location.coords.speed * MS_TO_KNOTS : null,
            headingDeg: location.coords.heading != null && location.coords.heading >= 0 ? location.coords.heading : null,
            source: 'gps',
            at: new Date(location.timestamp ?? Date.now()),
          });
          setGpsMotion({
            course: location.coords.heading ?? null,
            speedKts:
              location.coords.speed !== null && location.coords.speed !== undefined && location.coords.speed >= 0
                ? location.coords.speed * MS_TO_KNOTS
                : null,
          });
          setStatusMessage(
            `Tracking: ${formatCoordsDM(newPosition.latitude, newPosition.longitude)}`
          );
        }
      );

      Alert.alert(
        'Realtime GPS Tracking Started',
        'Your position will be tracked and displayed on the route map.\n\n' +
        '• Updates every 5 seconds\n' +
        '• Requires GPS/Location enabled\n' +
        '• Battery usage may increase',
        [{ text: 'OK', style: 'default' }]
      );
    } catch (error: any) {
      Alert.alert('Tracking Error', error.message || 'Could not start GPS tracking');
      setTrackingRunning(false);
    }
  };

  // ===== Stop Realtime GPS Tracking =====
  const stopRealTracking = () => {
    if (trackingSubscriptionRef.current) {
      trackingSubscriptionRef.current.remove();
      trackingSubscriptionRef.current = null;
    }
    setTrackingRunning(false);
    setTrackingPosition(null);
    setStatusMessage('GPS Tracking stopped');
  };

  // ===== Show Coordinate Format Help =====
  const showCoordinateFormatHelp = () => {
    const examples = getCoordinateFormatExamples();
    Alert.alert(
      'Supported Coordinate Formats',
      examples.join('\n'),
      [{ text: 'OK', style: 'default' }]
    );
  };

  // ===== Open Google Maps =====
  const openGoogleMaps = async (type: 'start' | 'destination') => {
    const input = type === 'start' ? startInput : destInput;

    if (!input.trim()) {
      Alert.alert('No Location', `Please enter a ${type} location first.`);
      return;
    }

    // Parse the input to get coordinates
    const coords = await parseLocationInput(input);
    if (!coords) {
      Alert.alert('Invalid Location', `Could not parse "${input}" as coordinates or location name.`);
      return;
    }

    // Update state with parsed coordinates
    if (type === 'start') {
      setStartPoint(coords);
    } else {
      setDestination(coords);
    }

    // Use Google Maps service to generate URL
    try {
      const mapsService = getGoogleMapsService();
      const url = mapsService.generateMapUrl(coords, [], []);
      Linking.openURL(url);
    } catch (err) {
      // Fallback to basic Google Maps URL
      const url = `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`;
      Linking.openURL(url);
    }
  };

  // ===== Location Permission and GPS =====
  useEffect(() => {
    requestLocationPermission();
  }, []);

  const requestLocationPermission = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        setLocationEnabled(true);
        getCurrentLocation();
      }
    } catch (err) {
      setError('Failed to get location permission');
    }
  };

  const getCurrentLocation = async () => {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const coords = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };
      setCurrentPosition(coords);

      // Auto-fill start point with current location
      if (!startInput) {
        setStartPoint(coords);
        setStartInput(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`);
      }
    } catch (err) {
      reportError('GPS', err);
    }
  };

  // ===== Open Date Picker =====
  const openDatePicker = () => {
    const date = new Date(startDate);
    setPickerYear(date.getFullYear());
    setPickerMonth(date.getMonth() + 1);
    setPickerDay(date.getDate());
    setShowDatePicker(true);
  };

  // ===== Confirm Date Picker =====
  const confirmDatePicker = () => {
    const dateStr = `${pickerYear}-${pickerMonth.toString().padStart(2, '0')}-${pickerDay.toString().padStart(2, '0')}`;
    setStartDate(dateStr);
    setShowDatePicker(false);
  };

  // ===== Fetch Weather for Route Corridor =====
  const handleFetchWeather = async () => {
    // Forecasts come from a GRIB on the device, Windy (with a key) or Open-Meteo (no key):
    // see services/weatherSource.ts
    setStatusMessage('Parsing locations...');

    // Parse start location
    const startCoords = await parseLocationInput(startInput);
    if (!startCoords) {
      Alert.alert('Invalid Start Location', 'Please enter valid coordinates (lat, lon) or a location name.');
      setStatusMessage('Invalid start location');
      return;
    }
    setStartPoint(startCoords);

    // Parse destination
    const destCoords = await parseLocationInput(destInput);
    if (!destCoords) {
      Alert.alert('Invalid Destination', 'Please enter valid coordinates (lat, lon) or a location name.');
      setStatusMessage('Invalid destination');
      return;
    }
    setDestination(destCoords);

    setLoadingWeather(true);
    setError(null);
    setStatusMessage('Fetching weather data...');

    try {
      const arriveBy = parseUtcDateTime(arriveByInput);
      const departure = arriveBy ? new Date(arriveBy.getTime() - 48 * 3600000) : new Date(startDate);
      const weather = await fetchRouteCorridorWeather(startCoords, destCoords, 50, { departure });
      if (weather.weatherPoints.length === 0) {
        setCorridorWeather(null);
        setStatusMessage('No weather available');
        Alert.alert(
          'No forecast available',
          `${(weather.errors ?? []).slice(0, 3).join('\n')}\n\nOffline? Import a GRIB file (for example from Saildocs), or download one for the route while you have a connection.`
        );
        return;
      }
      setCorridorWeather(weather);
      setWeatherFetchedAt(new Date());
      const sourceNames = (weather.sources ?? []).map((s) => WEATHER_SOURCE_LABELS[s as WeatherSourceId] ?? s).join(', ');

      // Estimate bytes fetched (rough calculation based on data points)
      const bytesEstimate = JSON.stringify(weather).length;
      setWeatherBytesFetched(bytesEstimate);

      setStatusMessage(`Weather fetched: ${bytesEstimate.toLocaleString()} bytes`);
      opLog('weather', 'Fetch Weather', `${weather.weatherPoints.length} points from ${sourceNames || 'unknown'} (Weather Source ${WEATHER_MODE_LABELS[getWeatherMode()]})`);
      Alert.alert(
        'Weather Data Fetched',
        `Source: ${sourceNames || 'unknown'}\n` +
        `Route: ${weather.weatherPoints.length} points\n` +
        `Data size: ${bytesEstimate.toLocaleString()} bytes\n\n` +
        `Avg Wind: ${weather.averageWindSpeed.toFixed(1)} kts\n` +
        `Max Wind: ${weather.maxWindSpeed.toFixed(1)} kts\n` +
        `Avg Waves: ${weather.averageWaveHeight.toFixed(1)} m\n` +
        `Max Waves: ${weather.maxWaveHeight.toFixed(1)} m`
      );
    } catch (err: any) {
      setError(err.message || 'Failed to fetch weather data');
      setStatusMessage('Weather fetch failed');
    } finally {
      setLoadingWeather(false);
    }
  };

  /** "Auto Create Passage Route" pressed before the forecast is loaded */
  const explainFetchWeatherFirst = () => {
    reportStatus('warning', 'Auto Create Passage Route', 'Fetch Weather First: the passage route is planned with the forecast along the route');
    opLog('auto-route', 'Auto Create Passage Route refused', 'Fetch Weather First');
    Alert.alert('Fetch Weather First', 'Tap "Fetch Weather" to load the forecast along the route, then "Auto Create Passage Route".');
  };

  // ===== Auto Create Passage Route =====
  const handlePlanRoute = async () => {
    setStatusMessage('Planning route...');

    // Wind threshold to run the engine: Settings → Passage settings (default 3 knots)
    const threshold = (await loadPassageSettings()).engineThresholdKts;

    // Ensure start and destination are parsed
    if (startPoint.latitude === 0 && startPoint.longitude === 0) {
      const startCoords = await parseLocationInput(startInput);
      if (!startCoords) {
        Alert.alert('Invalid Start', 'Please enter valid start coordinates or location name.');
        return;
      }
      setStartPoint(startCoords);
    }

    if (destination.latitude === 0 && destination.longitude === 0) {
      const destCoords = await parseLocationInput(destInput);
      if (!destCoords) {
        Alert.alert('Invalid Destination', 'Please enter valid destination coordinates or location name.');
        return;
      }
      setDestination(destCoords);
    }

    setLoadingRoute(true);
    setError(null);

    try {
      // Load arrival time window setting
      let ensureDaytimeArrival = true; // Default to enabled
      try {
        const arrivalWindowSetting = await AsyncStorage.getItem(ARRIVAL_TIME_WINDOW_STORAGE);
        ensureDaytimeArrival = arrivalWindowSetting === null ? true : arrivalWindowSetting === 'true';
      } catch (err) {
        console.log('Using default arrival time window setting (enabled)');
      }

      const config: RoutePlanningConfig = {
        startPoint,
        destination,
        sailingMode,
        windThreshold: threshold,
        avoidStorms: true,
        ensureDaytimeArrival,
        maxDailyDistance: 150,
        preferredWaypointInterval: 50,
        startDate: new Date(startDate),
        // Plan with the polar chosen on the Polar tab (factory Lagoon 440 if none)
        polar: (await getActivePolar()) ?? undefined,
        arriveBy: parseUtcDateTime(arriveByInput) ?? undefined,
        timeBufferPct: Number.isFinite(parseFloat(bufferPctInput)) ? parseFloat(bufferPctInput) : 20,
        planBPorts: planBPortsFromInput(),
        corridorWeather: corridorWeather ?? undefined,
      };
      if (arriveByInput.trim() && !config.arriveBy) {
        Alert.alert('Arrive by', 'Use the format YYYY-MM-DD HH:MM (UTC). Planning from the start date instead.');
      }

      opLog('auto-route', 'Auto Create Passage Route started', `${sailingMode} mode, engine below ${threshold} kts`);
      const route: Route = {
        ...(await planRoute(config)),
        checklist,
        planning: {
          sailingMode,
          ensureDaytimeArrival,
          startDate: new Date(startDate).toISOString(),
          arriveBy: config.arriveBy ? config.arriveBy.toISOString() : undefined,
        },
      };
      // Named after the forecast it was made with, for Compare Routes (v3.1 #10)
      const label = forecastLabel(route.passagePlan?.weatherSources ?? corridorWeather?.sources ?? [], weatherFetchedAt ?? new Date(), gribSummary);
      if (route.passagePlan) route.passagePlan.forecastLabel = label;
      route.name = `${label}: ${route.name}`;
      setPlannedRoute(route);
      await addPlannedPassage(route);
      const avg = route.passagePlan?.averageSpeedKts;
      setStatusMessage(`Passage route created: ${route.waypoints.length} waypoints${avg ? `, average ${avg.toFixed(1)} kts` : ''}`);
      opLog('auto-route', 'Auto Create Passage Route done', `${label}, ${route.waypoints.length} waypoints, ${route.passagePlan?.distanceNm ?? '?'} nm, average ${avg ?? '?'} kts`);
      // Show the new plan straight away on Passage → Passage Plan (v3.1 #6)
      (navigation as any).navigate('Passage', { tab: 'plan', routeId: route.id });

    } catch (err: any) {
      setErrorState(err.message || 'Failed to plan route'); // reported by the alert below
      setStatusMessage('Route planning failed');
      opLog('auto-route', 'Auto Create Passage Route failed', err?.message);
      Alert.alert('Passage Planning Failed', err.message || 'An error occurred');
    } finally {
      setLoadingRoute(false);
    }
  };

  // ===== Export Route to Route Tab =====
  const exportToRouteTab = () => {
    const warning = checklistWarning(checklist);
    if (plannedRoute && warning) {
      Alert.alert('Pre-departure checklist', `${warning}\n\nThe route is exported anyway: complete the checklist on the Passage tab before you leave.`);
    }
    if (plannedRoute) {
      // Store the route for the Route tab to pick up
      AsyncStorage.setItem('activeRoute', JSON.stringify(plannedRoute));
      setShowWaypointsModal(false);
      setStatusMessage(`Route exported to Route tab`);
      Alert.alert('Route Exported', 'The planned route has been exported to the Route tab. Switch to the Route tab to view and manage it.');
    }
  };

  // ===== Storm Detection Handler =====
  // Called by weatherMonitoringService when storm conditions are detected
  const handleStormDetected = async (alerts: WeatherAlert[], affectedWaypoints: Waypoint[]) => {
    setStormHandlingAlerts(alerts);
    setShowStormAlert(true);

    // If we have a current route, trigger re-plan
    if (plannedRoute && startPoint.latitude !== 0 && destination.latitude !== 0) {
      try {
        const threshold = (await loadPassageSettings()).engineThresholdKts;

        let ensureDaytimeArrival = true;
        try {
          const setting = await AsyncStorage.getItem(ARRIVAL_TIME_WINDOW_STORAGE);
          ensureDaytimeArrival = setting === null ? true : setting === 'true';
        } catch (_) {}

        const config: RoutePlanningConfig = {
          startPoint,
          destination,
          sailingMode,
          windThreshold: threshold,
          avoidStorms: true,
          ensureDaytimeArrival,
          maxDailyDistance: 150,
          preferredWaypointInterval: 50,
          startDate: new Date(startDate),
          polar: (await getActivePolar()) ?? undefined,
          timeBufferPct: plannedRoute.passagePlan?.bufferPct,
          planBPorts: plannedRoute.passagePlan?.planBPorts,
        };

        const result = await replanRouteForStorm(plannedRoute, config, affectedWaypoints);
        result.newRoute.checklist = plannedRoute.checklist;

        if (result.requiresConfirmation) {
          // >24hr deviation — require user acceptance
          setPendingReroute(result.newRoute);
          setRerouteDeviationHours(result.deviationHours);
          setRerouteAlertSummary(result.stormAlertSummary);
          setShowRerouteDialog(true);
        } else {
          // <=24hr deviation — auto-apply
          setPlannedRoute(result.newRoute);
          AsyncStorage.setItem('activeRoute', JSON.stringify(result.newRoute));
          setStatusMessage(`Route updated for storm (${result.deviationHours.toFixed(1)}h change)`);
        }
      } catch (err) {
        reportError('Storm re-route', err);
      }
    }
  };

  // ===== Accept Storm Reroute =====
  const acceptStormReroute = () => {
    if (pendingReroute) {
      setPlannedRoute(pendingReroute);
      AsyncStorage.setItem('activeRoute', JSON.stringify(pendingReroute));
      setStatusMessage(`Storm reroute accepted (${rerouteDeviationHours.toFixed(1)}h deviation)`);
    }
    setShowRerouteDialog(false);
    setPendingReroute(null);
  };

  // ===== Reject Storm Reroute =====
  const rejectStormReroute = () => {
    setShowRerouteDialog(false);
    setPendingReroute(null);
    setStatusMessage('Storm reroute declined — keeping current route');
  };

  // ===== Register storm callback with weather monitoring service =====
  useEffect(() => {
    const weatherService = getWeatherMonitoringService();
    weatherService.setOnStormDetected(handleStormDetected);
    return () => {
      weatherService.setOnStormDetected(() => {});
    };
  }, [plannedRoute, startPoint, destination, sailingMode, startDate]);

  // ===== Use Current Location =====
  const useCurrentLocationForStart = () => {
    if (currentPosition.latitude !== 0) {
      const gpsFormat = `${currentPosition.latitude.toFixed(6)}, ${currentPosition.longitude.toFixed(6)}`;
      setStartInput(gpsFormat);
      setStartPoint(currentPosition);
      setStatusMessage('GPS location set for start point');
    } else {
      Alert.alert('No GPS Data', 'Please enable location services');
    }
  };

  // ===== Get sail config display string =====
  const getSailConfigString = (waypoint: Waypoint): string => {
    if (!waypoint.sailConfiguration) return 'N/A';
    if (waypoint.useEngine) return '🔧 Use Engine';
    const config = waypoint.sailConfiguration;
    const trimAngle = waypoint.weatherForecast ? Math.abs(waypoint.weatherForecast.direction - 45) : 0;
    return `${config} @ ${trimAngle.toFixed(0)}° AWA`;
  };

  // ===== Get Route Modal Title =====
  const getRouteModalTitle = () => {
    if (!plannedRoute || plannedRoute.waypoints.length < 2) return 'Planned Route Waypoints';

    const start = plannedRoute.waypoints[0];
    const end = plannedRoute.waypoints[plannedRoute.waypoints.length - 1];

    // Calculate total miles
    const totalMiles = plannedRoute.waypoints.reduce((sum, wp, i) => {
      return i > 0 ? sum + (wp.legDistance || 0) : sum;
    }, 0);

    // Calculate total time
    const startTime = new Date(startDate);
    const endTime = end.estimatedArrival ? new Date(end.estimatedArrival) : startTime;
    const totalMs = endTime.getTime() - startTime.getTime();
    const totalDays = Math.floor(totalMs / (1000 * 60 * 60 * 24));
    const totalHours = Math.floor((totalMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    const timeStr = totalDays > 0 ? `${totalDays} days ${totalHours} hours` : `${totalHours} hours`;

    return `Auto Planning Route`;
  };

  // Forecast along the route with the date the boat is expected at each point (v3.0 #9)
  const weatherTimeline = corridorWeather
    ? routeWeatherTimeline(
        corridorWeather,
        arrivalRecommendation?.departure ?? new Date(`${startDate}T00:00:00Z`),
        passageSettings.planningSpeedKts,
        plannedRoute?.waypoints
      )
    : [];

  return (
    <View style={styles.container}>
    <InnerTabs
      selectedKey={innerTab}
      onSelect={setInnerTab}
      header={
        <View style={styles.topBar}>
          <Text style={styles.topBarTitle}>Passage Planning</Text>
          <ButtonRow>
            <TouchableOpacity
              onPress={loadExamplePassage}
              style={styles.exampleButton}
              accessibilityLabel="Load the Copenhagen to Oslo example"
              accessibilityHint="Fill the planner with the Copenhagen to Oslo example passage"
              testID="load-example"
            >
              <Text style={styles.exampleButtonText}>📘 Load Example: Copenhagen → Oslo</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={loadSimulationRoute}
              style={[styles.simulationButton, simulationRunning && styles.simulationButtonRunning]}
              accessibilityLabel={simulationRunning ? "Stop simulation" : "Start route simulation"}
              accessibilityHint={simulationRunning ? "Stop the current route simulation" : "Start a route simulation with weather changes"}
            >
              <Text style={styles.simulationButtonText}>
                {simulationRunning ? 'Stop Sim' : 'Simulation'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowSavedRoutesModal(true)}
              style={styles.loadButton}
              accessibilityLabel="Load Saved Route In Profile"
              accessibilityHint="View and load previously saved routes"
            >
              <Text style={styles.loadButtonText}>Load Saved Route In Profile</Text>
            </TouchableOpacity>
          </ButtonRow>
        </View>
      }
      tabs={[
        {
          key: 'plan',
          label: 'Plan',
          render: () => (
            <View>
              {error && <ErrorPanel error={error} onDismiss={() => setError(null)} />}
            {/* ===== SECTION 2: SAILING MODE ===== */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>⛵ Sailing Mode</Text>
        <View style={styles.radioGroup}>
          <TouchableOpacity
            style={[styles.radioButton, sailingMode === SailingMode.COMFORT && styles.radioButtonSelected]}
            onPress={() => setSailingMode(SailingMode.COMFORT)}
            accessibilityLabel="Comfort sailing mode"
            accessibilityHint="Comfort sailing mode - prioritizes safety and ease of sailing"
          >
            <View style={styles.radioCircle}>
              {sailingMode === SailingMode.COMFORT && <View style={styles.radioSelected} />}
            </View>
            <Text style={styles.radioLabel}>Comfort</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.radioButton, sailingMode === SailingMode.SPEED && styles.radioButtonSelected]}
            onPress={() => setSailingMode(SailingMode.SPEED)}
            accessibilityLabel="Speed sailing mode"
            accessibilityHint="Speed sailing mode - optimizes for maximum speed"
          >
            <View style={styles.radioCircle}>
              {sailingMode === SailingMode.SPEED && <View style={styles.radioSelected} />}
            </View>
            <Text style={styles.radioLabel}>Speed</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.radioButton, sailingMode === SailingMode.MIXED && styles.radioButtonSelected]}
            onPress={() => setSailingMode(SailingMode.MIXED)}
            accessibilityLabel="Mixed sailing mode"
            accessibilityHint="Mixed sailing mode - balances speed and comfort"
          >
            <View style={styles.radioCircle}>
              {sailingMode === SailingMode.MIXED && <View style={styles.radioSelected} />}
            </View>
            <Text style={styles.radioLabel}>Mixed</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.helpText}>
          {sailingMode === SailingMode.COMFORT && 'Prioritizes safety and ease of sailing'}
          {sailingMode === SailingMode.SPEED && 'Optimizes for maximum speed'}
          {sailingMode === SailingMode.MIXED && 'Balances speed and comfort'}
        </Text>
      </View>


              <View style={styles.section}>
                {/* First run: offer the Copenhagen -> Oslo example */}
                {showOnboarding && (
                  <View style={{ backgroundColor: '#E3F2FD', borderRadius: 8, padding: 12, marginBottom: 10 }}>
                    <Text style={{ fontWeight: '700', color: '#0D47A1', marginBottom: 4 }}>New to Sailing AI?</Text>
                    <Text style={{ color: '#333', fontSize: 13 }}>
                      Load the Copenhagen → Oslo example (button at the top) to see passage planning: weather along the route, polar-based timing, daylight arrival, Plan B ports and the pre-departure checklist on the Passage tab.
                    </Text>
                    <ButtonRow style={{ marginTop: 8 }}>
                      <TouchableOpacity onPress={loadExamplePassage} style={{ backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 }} accessibilityLabel="Load the example passage">
                        <Text style={{ color: '#FFF', fontWeight: '600' }}>Load example</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={dismissOnboarding} style={{ paddingHorizontal: 12, paddingVertical: 8 }} accessibilityLabel="Dismiss the example offer">
                        <Text style={{ color: '#0066CC', fontWeight: '600' }}>No thanks</Text>
                      </TouchableOpacity>
                    </ButtonRow>
                  </View>
                )}

        {/* Start Point */}
        <View style={[styles.subsection, { flexDirection: dims.isMobile ? 'column' : 'row', gap: 12 }]}>
          <View style={[styles.pointContainer, dims.isMobile ? { flex: 1 } : { flex: 1 }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { fontSize: selectByDevice(responsiveValues.fontSize.subtitle, dims.deviceType) }]}>
                Start Point
              </Text>
            </View>
            <View style={[styles.labelButtons, { flexWrap: dims.isMobile ? 'wrap' : 'nowrap' }]}>
              <TouchableOpacity
                onPress={useCurrentLocationForStart}
                style={styles.gpsButton}
                accessibilityLabel="Use GPS for start point"
                accessibilityHint="Set start point to current GPS location"
              >
                <Text style={styles.gpsButtonText}>GPS</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => openGoogleMaps('start')}
                style={styles.mapButton}
                accessibilityLabel="Open Map"
                accessibilityHint="Open Google Maps to select start location"
              >
                <Text style={styles.mapButtonText}>Open Map</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, { fontSize: selectByDevice(responsiveValues.fontSize.body, dims.deviceType) }]}
              placeholder="e.g. 25.7617, -80.1918 or 25°45.7'N, 80°11.5'W"
              value={startInput}
              onChangeText={setStartInput}
              placeholderTextColor="#999"
            />
            {startPoint.latitude !== 0 && (
              <Text style={[styles.coordDisplay, { fontSize: selectByDevice(responsiveValues.fontSize.small, dims.deviceType) }]}>
                Parsed: {formatCoordsDM(startPoint.latitude, startPoint.longitude)}
              </Text>
            )}
          </View>

          {/* End Point */}
          <View style={[styles.pointContainer, dims.isMobile ? { flex: 1 } : { flex: 1 }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { fontSize: selectByDevice(responsiveValues.fontSize.subtitle, dims.deviceType) }]}>
                End Point
              </Text>
            </View>
            <View style={styles.labelButtons}>
              <TouchableOpacity
                onPress={() => openGoogleMaps('destination')}
                style={styles.mapButton}
                accessibilityLabel="Open Map"
                accessibilityHint="Open Google Maps to select end location"
              >
                <Text style={styles.mapButtonText}>Open Map</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, { fontSize: selectByDevice(responsiveValues.fontSize.body, dims.deviceType) }]}
              placeholder="e.g. 32.2949, -64.7814 or 32°17.7'N, 64°46.9'W"
              value={destInput}
              onChangeText={setDestInput}
              placeholderTextColor="#999"
            />
            {destination.latitude !== 0 && (
              <Text style={[styles.coordDisplay, { fontSize: selectByDevice(responsiveValues.fontSize.small, dims.deviceType) }]}>
                Parsed: {formatCoordsDM(destination.latitude, destination.longitude)}
              </Text>
            )}
          </View>
        </View>


                {/* Departure and Arrive by (UTC) on one line (v3.0 #8) */}
                <View style={[styles.subsection, { flexDirection: dims.isMobile ? 'column' : 'row', gap: 12 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Departure</Text>
                    <View style={styles.dateRow}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        placeholder="YYYY-MM-DD"
                        value={startDate}
                        onChangeText={setStartDate}
                        accessibilityLabel="Departure date"
                      />
                      <TouchableOpacity
                        onPress={openDatePicker}
                        style={styles.pickDateButton}
                        accessibilityLabel="Pick Date"
                        accessibilityHint="Open calendar to select the departure date"
                      >
                        <Text style={styles.pickDateButtonText}>📅</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Arrive by (UTC)</Text>
                    <View style={styles.dateRow}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={arriveByInput}
                        onChangeText={setArriveByInput}
                        placeholder="YYYY-MM-DD HH:MM"
                        placeholderTextColor="#999"
                        autoCapitalize="none"
                        accessibilityLabel="Arrive by, UTC date and time"
                      />
                      {arrivalRecommendation && arriveByInput !== arrivalRecommendation.arriveByText ? (
                        <TouchableOpacity
                          onPress={useRecommendedArriveBy}
                          style={styles.recommendButton}
                          accessibilityLabel="Use the recommended arrive by time"
                        >
                          <Text style={styles.recommendButtonText}>Recommend</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>
                {arrivalRecommendation ? (
                  <View style={styles.recommendBox} testID="arrival-recommendation">
                    <Text style={styles.recommendTitle}>
                      Recommended: depart {arrivalRecommendation.departureText} UTC → arrive by {arrivalRecommendation.arriveByText} UTC
                    </Text>
                    <Text style={styles.helpText}>
                      {arrivalRecommendation.distanceNm.toFixed(0)} nm at {passageSettings.planningSpeedKts} kts + {passageSettings.bufferPct}% buffer time ≈ {arrivalRecommendation.passageHours.toFixed(0)} h: allow {arrivalRecommendation.maxDays} day{arrivalRecommendation.maxDays === 1 ? '' : 's'} and arrive in the morning ({String(passageSettings.arrivalHourUtc).padStart(2, '0')}:00 UTC). "Auto Create Passage Route" refines the departure from your polar and the forecast.
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.helpText}>Enter the start and end points to get a recommended arrival and departure time.</Text>
                )}
                <Text style={styles.disclaimerNote} testID="plan-disclaimer">⚠ {DISCLAIMER_PLAN_NOTE}</Text>

                {/* Plan B ports and offline GRIB */}
                <PassagePlanPanel
                  planBText={planBText}
                  onPlanBTextChange={setPlanBText}
                  grib={gribSummary}
                  gribBusy={gribBusy}
                  onImportGrib={handleImportGrib}
                  onDownloadGrib={handleDownloadGrib}
                  onClearGrib={handleClearGrib}
                  gribError={gribError}
                  onDismissGribError={() => setGribError(null)}
                  weatherMode={weatherMode}
                  onWeatherModeChange={changeWeatherMode}
                  gribArea={gribArea}
                  gribHours={gribHours}
                  downloadDescription={gribDownloadDescription}
                />
              </View>

              {/* Actions: compact buttons sharing rows (v3.0 #2) */}
              <View style={styles.section}>
                <ButtonRow>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.weatherButton, loadingWeather && styles.buttonDisabled]}
                    onPress={handleFetchWeather}
                    disabled={loadingWeather}
                  >
                    {loadingWeather ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <>
                        <Text style={styles.buttonIcon}>🌤️</Text>
                        <Text style={styles.actionButtonText}>Fetch Weather</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {/* Greyed out until the weather is fetched; pressing it then says "Fetch Weather First" (v3.1 #5) */}
                  <TouchableOpacity
                    style={[styles.actionButton, styles.planButton, (loadingRoute || !corridorWeather) && styles.buttonDisabled]}
                    onPress={corridorWeather ? handlePlanRoute : explainFetchWeatherFirst}
                    disabled={loadingRoute}
                    accessibilityLabel={corridorWeather ? 'Auto Create Passage Route' : 'Auto Create Passage Route (Fetch Weather First)'}
                    testID="auto-create-passage-route"
                  >
                    {loadingRoute ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <>
                        <Text style={styles.buttonIcon}>🗺️</Text>
                        <Text style={styles.actionButtonText}>Auto Create Passage Route</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  {/* Same size and colour as Fetch Weather (v3.1 #7) */}
                  <TouchableOpacity
                    onPress={reverseRoute}
                    style={[styles.actionButton, styles.weatherButton]}
                    accessibilityLabel="Reverse Route"
                    testID="reverse-route"
                  >
                    <Text style={styles.buttonIcon}>⇅</Text>
                    <Text style={styles.actionButtonText}>Reverse Route</Text>
                  </TouchableOpacity>
                </ButtonRow>
                <Text style={styles.helpText}>
                  Pre-departure checklist: {checklist.filter((c) => c.done).length}/{checklist.length} done (Passage tab).
                </Text>
              </View>

      {/* ===== SIMULATION STATUS SECTION ===== */}
      {simulationRunning && simulatedWeather && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Simulation Status</Text>
          <View style={styles.simulationStatus}>
            <View style={styles.simStatRow}>
              <Text style={styles.simStatLabel}>Day:</Text>
              <Text style={styles.simStatValue}>{Math.floor(simulatedWeather.hour / 24) + 1}</Text>
            </View>
            <View style={styles.simStatRow}>
              <Text style={styles.simStatLabel}>Hour:</Text>
              <Text style={styles.simStatValue}>{simulatedWeather.hour % 24}:00</Text>
            </View>
            <View style={styles.simStatRow}>
              <Text style={styles.simStatLabel}>Wind:</Text>
              <Text style={styles.simStatValue}>{simulatedWeather.windSpeed} kts @ {simulatedWeather.windDirection}°</Text>
            </View>
            <View style={styles.simStatRow}>
              <Text style={styles.simStatLabel}>Waves:</Text>
              <Text style={styles.simStatValue}>{simulatedWeather.waveHeight}m</Text>
            </View>
            <View style={styles.simStatRow}>
              <Text style={styles.simStatLabel}>Conditions:</Text>
              <Text style={[styles.simStatValue, { color: simulatedWeather.conditions === 'storm' ? '#F44336' : simulatedWeather.conditions === 'rough' ? '#FF9800' : '#4CAF50' }]}>
                {simulatedWeather.conditions.charAt(0).toUpperCase() + simulatedWeather.conditions.slice(1)}
              </Text>
            </View>
          </View>

          {/* Storm Alerts */}
          {stormAlerts.length > 0 && (
            <View style={styles.alertsContainer}>
              <Text style={styles.alertsTitle}>Active Alerts ({stormAlerts.length})</Text>
              {stormAlerts.slice(-3).map((alert, index) => (
                <View key={alert.id} style={[styles.alertItem, { backgroundColor: alert.severity === 'warning' ? '#FFEBEE' : alert.severity === 'watch' ? '#FFF3E0' : '#E3F2FD' }]}>
                  <Text style={styles.alertType}>{alert.type.toUpperCase()}</Text>
                  <Text style={styles.alertMessage}>{alert.message}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

            </View>
          ),
        },
        {
          key: 'weather',
          label: 'Weather',
          badge: corridorWeather ? corridorWeather.weatherPoints.length : undefined,
          render: () => (
            <View>
              {!corridorWeather ? (
                <View style={styles.section}>
                  <Text style={styles.helpText}>No forecast yet: enter the start and end points on the Plan tab, then fetch the weather.</Text>
                  <ButtonRow style={{ marginTop: 8 }}>
                    <TouchableOpacity style={[styles.actionButton, styles.weatherButton]} onPress={handleFetchWeather} disabled={loadingWeather}>
                      {loadingWeather ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.actionButtonText}>🌤️ Fetch Weather</Text>}
                    </TouchableOpacity>
                  </ButtonRow>
                </View>
              ) : null}
      {/* ===== SECTION 5: WEATHER CORRIDOR DISPLAY ===== */}
      {corridorWeather && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🌊 Route Weather Summary</Text>

          {/* Area Coverage Info */}
          <View style={styles.weatherAreaInfo}>
            <Text style={styles.weatherAreaText}>
              Coverage Area: {calculateRouteDistance(corridorWeather.startPoint, corridorWeather.endPoint).toFixed(0)} NM route
            </Text>
            <Text style={styles.weatherAreaText}>
              Fetched: {new Date().toLocaleTimeString()}
            </Text>
          </View>

          {/* Weather Statistics */}
          <View style={styles.weatherStats}>
            <View style={styles.weatherStat}>
              <Text style={styles.weatherStatLabel}>Avg Wind</Text>
              <Text style={styles.weatherStatValue}>{corridorWeather.averageWindSpeed.toFixed(1)} kts</Text>
            </View>
            <View style={styles.weatherStat}>
              <Text style={styles.weatherStatLabel}>Max Wind</Text>
              <Text style={styles.weatherStatValue}>{corridorWeather.maxWindSpeed.toFixed(1)} kts</Text>
            </View>
            <View style={styles.weatherStat}>
              <Text style={styles.weatherStatLabel}>Avg Waves</Text>
              <Text style={styles.weatherStatValue}>{corridorWeather.averageWaveHeight.toFixed(1)} m</Text>
            </View>
            <View style={styles.weatherStat}>
              <Text style={styles.weatherStatLabel}>Max Waves</Text>
              <Text style={styles.weatherStatValue}>{corridorWeather.maxWaveHeight.toFixed(1)} m</Text>
            </View>
          </View>

          {/* Passage plan from the planner (polar + forecast timing) */}
          {plannedRoute?.passagePlan && <PassagePlanSummaryCard plan={plannedRoute.passagePlan} />}

          {/* Rough start time before a route is planned */}
          {!plannedRoute?.passagePlan && arrivalRecommendation && (
            <View style={styles.suggestedStartBox}>
              <Text style={styles.suggestedStartTitle}>Suggested Departure Time</Text>
              <View style={styles.suggestedStartContent}>
                <View style={styles.suggestedStartItem}>
                  <Text style={styles.suggestedStartIcon}>🚀</Text>
                  <Text style={styles.suggestedStartLabel}>Depart:</Text>
                  <Text style={styles.suggestedStartValue}>{arrivalRecommendation.departureText} UTC</Text>
                </View>
                <View style={styles.suggestedStartItem}>
                  <Text style={styles.suggestedStartIcon}>🏁</Text>
                  <Text style={styles.suggestedStartLabel}>Arrive:</Text>
                  <Text style={styles.suggestedStartValue}>{arrivalRecommendation.arriveByText} UTC</Text>
                </View>
              </View>
              <Text style={styles.suggestedStartHint}>
                From the recommended morning arrival (Arrive by) and the passage time with buffer. "Auto Create Passage Route" works out the departure from your polar and the forecast for each leg.
              </Text>
            </View>
          )}

          {/* The Forecasted Weather Along The Route: date inside each circle (v3.0 #9) */}
          <View style={styles.weatherMapContainer}>
            <Text style={styles.weatherMapTitle}>The Forecasted Weather Along The Route</Text>
            <View style={styles.weatherMapGrid}>
              {weatherTimeline.map((point, index) => {
                const label = circleDateLabel(point.time);
                return (
                  <View
                    key={index}
                    style={styles.weatherMapPoint}
                    accessibilityLabel={`${point.distanceNm.toFixed(0)} nm, ${label.day} ${label.month} ${label.hour}: wind ${point.forecast.windSpeed.toFixed(0)} knots`}
                  >
                    <View style={[styles.weatherMapDot, { backgroundColor: windColor(point.forecast.windSpeed) }, point.beyondRange && styles.weatherMapDotStale]}>
                      <Text style={styles.weatherMapDay}>{label.day}</Text>
                      <Text style={styles.weatherMapMonth}>{label.month}</Text>
                    </View>
                    <Text style={styles.weatherMapLabel}>{label.hour}</Text>
                    <Text style={styles.weatherMapWind}>{point.forecast.windSpeed.toFixed(0)} kt</Text>
                    <Text style={styles.weatherMapLabel}>{point.distanceNm.toFixed(0)} nm</Text>
                  </View>
                );
              })}
            </View>
            <View style={styles.weatherMapLegend}>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: '#2196F3' }]} />
                <Text style={styles.legendLabel}>Light (&lt;8)</Text>
              </View>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: '#4CAF50' }]} />
                <Text style={styles.legendLabel}>Moderate (8-15)</Text>
              </View>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: '#FF9800' }]} />
                <Text style={styles.legendLabel}>Strong (15-25)</Text>
              </View>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: '#F44336' }]} />
                <Text style={styles.legendLabel}>Heavy (&gt;25)</Text>
              </View>
            </View>
            <Text style={styles.helpText}>
              Date (UTC) the boat is expected at each point{plannedRoute ? ' on the planned route' : `, sailing at ${passageSettings.planningSpeedKts} kts from the departure`}; wind in knots below.
            </Text>
          </View>

          <Text style={styles.helpText}>
            {corridorWeather.weatherPoints.length} weather points sampled along route corridor
          </Text>
        </View>
      )}

            </View>
          ),
        },
        {
          key: 'conditions',
          label: 'Conditions',
          render: () => (
            <View>
      {/* ===== SECTION 6: CURRENT WIND & SAIL RECOMMENDATION ===== */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>💨 Current Sailing Conditions</Text>

        <View style={styles.inputRow}>
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Wind Speed (kts)</Text>
            <TextInput
              style={styles.input}
              value={windSpeed}
              onChangeText={(text) => setWindSpeed(sanitizeNumericInput(text))}
              keyboardType="numeric"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>True Wind Angle (°)</Text>
            <TextInput
              style={styles.input}
              value={trueWindAngle}
              onChangeText={(text) => setTrueWindAngle(sanitizeNumericInput(text))}
              keyboardType="numeric"
            />
          </View>
        </View>

        {sailRecommendation && (
          <View style={styles.recommendationBox}>
            <Text style={styles.recommendationTitle}>Recommended Sail Configuration:</Text>
            <SailConfigDisplay
              configuration={sailRecommendation.configuration}
              expectedSpeed={sailRecommendation.expectedSpeed}
              description={sailRecommendation.description}
              reefingAdvice={sailRecommendation.reefingAdvice}
            />
          </View>
        )}

        {/* Wind rose (heading-up). Simulation: its wind, heading, COG, next waypoint and current.
            Otherwise the wind speed and TWA typed above, on the compass/GPS heading. */}
        {(() => {
          const sim = simulationRunning ? simulatedWeather : null;
          const boatPos = trackingRunning ? trackingPosition : sim?.boatPosition;
          const wps = plannedRoute?.waypoints ?? [];
          const next = wps[(sim?.currentWaypointIndex ?? 0) + 1];
          const nextPos = next ? next.coordinates ?? { latitude: next.latitude, longitude: next.longitude } : undefined;
          const bearing = boatPos && nextPos ? calculateBearing(boatPos, nextPos) : undefined;
          const distance = boatPos && nextPos ? calculateDistance(boatPos, nextPos) : undefined;
          return (
            <SailingRose
              trueWindAngle={parseFloat(trueWindAngle) || 90}
              windDirection={sim?.windDirection}
              windSpeed={sim?.windSpeed ?? (parseFloat(windSpeed) || 10)}
              boatHeading={trackingRunning ? boatHeadingReading?.heading ?? 0 : sim?.boatHeading ?? 0}
              cog={sim?.courseOverGround}
              boatSpeed={sailRecommendation?.expectedSpeed}
              bearingToWaypoint={bearing}
              distanceToWaypoint={distance}
              waypointName={next?.name}
              current={next?.currentSpeed ? { set: next.currentDirection ?? 0, drift: next.currentSpeed } : undefined}
              sailRecommendation={sailRecommendation}
              waveHeight={sim?.waveHeight}
              conditions={sim?.conditions}
              isSimulation={simulationRunning}
            />
          );
        })()}
      </View>

            </View>
          ),
        },
        {
          key: 'map',
          label: 'Route Map',
          render: () => (
            <View>
              {!(plannedRoute && plannedRoute.waypoints.length >= 2) ? (
                <View style={styles.section}>
                  <Text style={styles.helpText}>Plan a route (Plan tab → Auto Create Passage Route) or load a saved route to see it on the map.</Text>
                </View>
              ) : null}
      {/* ===== SECTION 7: ROUTE MAP VIEW ===== */}
      {plannedRoute && plannedRoute.waypoints.length >= 2 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Route Map</Text>
          <RouteMapView
            waypoints={plannedRoute.waypoints}
            routeName={plannedRoute.name}
            currentWaypointIndex={simulatedWeather?.currentWaypointIndex || 0}
            simulatedPosition={trackingRunning ? trackingPosition || undefined : simulatedWeather?.boatPosition}
            stormLocations={[
              // Add storm location if present
              ...(simulatedWeather?.hasStorm && simulatedWeather?.stormLocation
                ? [{ lat: simulatedWeather.stormLocation.latitude, lon: simulatedWeather.stormLocation.longitude, type: 'storm' as const }]
                : []),
              // Add squall locations
              ...(simulatedWeather?.squalls?.map(sq => ({
                lat: sq.location.latitude,
                lon: sq.location.longitude,
                type: 'squall' as const,
              })) || []),
            ]}
            trackingRunning={trackingRunning}
            simulationRunning={simulationRunning}
            simulationCompleted={simulationCompleted}
            simulationHour={simulationHour}
            windDirection={simulatedWeather?.windDirection || 0}
            windSpeed={simulatedWeather?.windSpeed || 0}
            onStartTracking={startRealTracking}
            onStopTracking={stopRealTracking}
            onStartSimulation={loadSimulationRoute}
            onStopSimulation={stopSimulation}
          />
        </View>
      )}

            </View>
          ),
        },
      ]}
    />

      {/* ===== STORM REROUTE CONFIRMATION MODAL ===== */}
      <Modal
        visible={showRerouteDialog}
        transparent={true}
        animationType="fade"
        onRequestClose={() => handleRerouteConfirm(false)}
      >
        <View style={styles.rerouteModalOverlay}>
          <View style={styles.rerouteModalContent}>
            <Text style={styles.rerouteModalIcon}>⚠️</Text>
            <Text style={styles.rerouteModalTitle}>Storm Detected!</Text>
            <Text style={styles.rerouteModalMessage}>
              A storm system has been detected on your planned route.{'\n\n'}
              Would you like to add a new waypoint to navigate around the storm and continue on a safer route?
            </Text>
            <View style={styles.rerouteModalButtons}>
              <TouchableOpacity
                style={[styles.rerouteModalButton, styles.rerouteModalButtonNo]}
                onPress={() => handleRerouteConfirm(false)}
              >
                <Text style={styles.rerouteModalButtonText}>No, Continue</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.rerouteModalButton, styles.rerouteModalButtonYes]}
                onPress={() => handleRerouteConfirm(true)}
              >
                <Text style={styles.rerouteModalButtonText}>Yes, Reroute</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Date Picker Modal */}
      <Modal
        visible={showDatePicker}
        animationType="slide"
        onRequestClose={() => setShowDatePicker(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Departure Date</Text>
            <TouchableOpacity onPress={() => setShowDatePicker(false)}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.datePickerContainer}>
            <View style={styles.datePickerRow}>
              <Text style={styles.datePickerLabel}>Year</Text>
              <TouchableOpacity onPress={() => setPickerYear(pickerYear - 1)} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>-</Text>
              </TouchableOpacity>
              <Text style={styles.datePickerValue}>{pickerYear}</Text>
              <TouchableOpacity onPress={() => setPickerYear(pickerYear + 1)} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>+</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.datePickerRow}>
              <Text style={styles.datePickerLabel}>Month</Text>
              <TouchableOpacity onPress={() => setPickerMonth(Math.max(1, pickerMonth - 1))} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>-</Text>
              </TouchableOpacity>
              <Text style={styles.datePickerValue}>{pickerMonth.toString().padStart(2, '0')}</Text>
              <TouchableOpacity onPress={() => setPickerMonth(Math.min(12, pickerMonth + 1))} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>+</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.datePickerRow}>
              <Text style={styles.datePickerLabel}>Day</Text>
              <TouchableOpacity onPress={() => setPickerDay(Math.max(1, pickerDay - 1))} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>-</Text>
              </TouchableOpacity>
              <Text style={styles.datePickerValue}>{pickerDay.toString().padStart(2, '0')}</Text>
              <TouchableOpacity onPress={() => setPickerDay(Math.min(31, pickerDay + 1))} style={styles.datePickerButton}>
                <Text style={styles.datePickerButtonText}>+</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity onPress={confirmDatePicker} style={styles.confirmDateButton}>
              <Text style={styles.confirmDateButtonText}>Confirm Date</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ===== WEATHER ALERT POPUP MODAL ===== */}
      <Modal
        visible={showWeatherAlert}
        transparent={true}
        animationType="fade"
        onRequestClose={() => {
          setShowWeatherAlert(false);
          setCurrentWeatherAlert(null);
        }}
      >
        <View style={styles.weatherAlertOverlay}>
          <View style={styles.weatherAlertContent}>
            {/* Close Button */}
            <TouchableOpacity
              style={styles.weatherAlertCloseButton}
              onPress={() => {
                setShowWeatherAlert(false);
                setCurrentWeatherAlert(null);
              }}
            >
              <Text style={styles.weatherAlertCloseText}>✕</Text>
            </TouchableOpacity>

            {/* Alert Icon based on severity */}
            <Text style={styles.weatherAlertIcon}>
              {currentWeatherAlert?.severity === 'warning' ? '🌪️' :
               currentWeatherAlert?.severity === 'watch' ? '⚠️' : 'ℹ️'}
            </Text>

            {/* Alert Title */}
            <Text style={styles.weatherAlertTitle}>
              Weather Alert: {currentWeatherAlert?.severity?.toUpperCase()}
            </Text>

            {/* Alert Type */}
            <Text style={styles.weatherAlertType}>
              {currentWeatherAlert?.type?.toUpperCase()}
            </Text>

            {/* Alert Message */}
            <Text style={styles.weatherAlertMessage}>
              {currentWeatherAlert?.message}
            </Text>

            {/* GPS Location */}
            <View style={styles.weatherAlertLocation}>
              <Text style={styles.weatherAlertLocationIcon}>📍</Text>
              <Text style={styles.weatherAlertLocationText}>
                GPS Location: {currentWeatherAlert?.location ? formatCoordsDM(currentWeatherAlert.location.latitude, currentWeatherAlert.location.longitude) : 'Unknown'}
              </Text>
            </View>

            {/* Current Position (if available) */}
            {currentPosition.latitude !== 0 && (
              <View style={styles.weatherAlertLocation}>
                <Text style={styles.weatherAlertLocationIcon}>🚤</Text>
                <Text style={styles.weatherAlertLocationText}>
                  Your Position: {formatCoordsDM(currentPosition.latitude, currentPosition.longitude)}
                </Text>
              </View>
            )}

            {/* Auto-close notice */}
            <Text style={styles.weatherAlertAutoClose}>
              This alert will auto-close in 30 seconds
            </Text>

            {/* Acknowledge Button */}
            <TouchableOpacity
              style={styles.weatherAlertAckButton}
              onPress={() => {
                setShowWeatherAlert(false);
                setCurrentWeatherAlert(null);
              }}
            >
              <Text style={styles.weatherAlertAckButtonText}>Acknowledge</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Bottom spacing */}
      <View style={{ height: 40 }} />


      {/* ===== WAYPOINTS MODAL ===== */}
      <Modal
        visible={showWaypointsModal}
        animationType="slide"
        onRequestClose={() => setShowWaypointsModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{getRouteModalTitle()}</Text>
            <TouchableOpacity onPress={() => setShowWaypointsModal(false)}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>

          {plannedRoute && (
            <>
              <Text style={styles.routeInfo}>
                {plannedRoute.name}
              </Text>
              {plannedRoute.passagePlan && (
                <View style={{ paddingHorizontal: 12 }}>
                  <PassagePlanSummaryCard plan={plannedRoute.passagePlan} />
                </View>
              )}

              <FlatList
                data={plannedRoute.waypoints}
                keyExtractor={(item, index) => `wp-${index}`}
                renderItem={({ item, index }) => (
                  <View style={styles.waypointItem}>
                    <View style={styles.waypointHeader}>
                      <Text style={styles.waypointName}>{item.name}</Text>
                      {item.useEngine && <Text style={styles.engineBadge}>ENGINE</Text>}
                      {item.usePreventer && (
                        <Text style={[styles.engineBadge, { backgroundColor: '#E65100' }]}>🔗 PREVENTER</Text>
                      )}
                    </View>
                    <Text style={styles.waypointCoords}>
                      {formatCoordsDM(item.coordinates.latitude, item.coordinates.longitude)}
                    </Text>

                    {/* Wind and Weather Info */}
                    {item.weatherForecast && (
                      <View style={styles.waypointWeather}>
                        <View style={styles.waypointWeatherRow}>
                          <Text style={styles.waypointWeatherIcon}>💨</Text>
                          <Text style={styles.waypointWeatherText}>
                            Wind: {item.weatherForecast.windSpeed.toFixed(0)} kts @ {item.weatherForecast.windDirection}°
                          </Text>
                        </View>
                        <View style={styles.waypointWeatherRow}>
                          <Text style={styles.waypointWeatherIcon}>🌊</Text>
                          <Text style={styles.waypointWeatherText}>
                            Waves: {item.weatherForecast.waveHeight.toFixed(1)} m
                          </Text>
                        </View>
                        <View style={styles.waypointWeatherRow}>
                          <Text style={styles.waypointWeatherIcon}>🌡️</Text>
                          <Text style={styles.waypointWeatherText}>
                            Gusts: {item.weatherForecast.gustSpeed.toFixed(0)} kts
                          </Text>
                        </View>
                        {item.forecastTime && (
                          <Text style={[styles.waypointWeatherText, { fontSize: 11, color: item.forecastBeyondRange ? '#D32F2F' : '#666' }]}>
                            Forecast for {new Date(item.forecastTime).toISOString().slice(0, 16).replace('T', ' ')} UTC
                            {item.weatherSource ? ` · ${WEATHER_SOURCE_LABELS[item.weatherSource as WeatherSourceId] ?? item.weatherSource}` : ''}
                            {item.forecastBeyondRange ? ' · beyond the forecast range' : ''}
                          </Text>
                        )}
                      </View>
                    )}
                    {item.nearestPlanB && (
                      <Text style={[styles.waypointSail, { color: '#4A148C' }]}>
                        🛟 Plan B: {describePlanB(item.nearestPlanB)}
                      </Text>
                    )}

                    {/* Tide Info (estimated based on time) */}
                    {item.estimatedArrival && (
                      <View style={styles.waypointTide}>
                        <Text style={styles.waypointWeatherIcon}>🌙</Text>
                        <Text style={styles.waypointTideText}>
                          Tide: {getTideEstimate(new Date(item.estimatedArrival))}
                        </Text>
                      </View>
                    )}

                    <Text style={styles.waypointSail}>
                      Sail: {getSailConfigString(item)}
                    </Text>
                    <Text style={styles.waypointSail}>
                      🧭 COG: {item.cog != null ? `${item.cog.toFixed(0)}°` : 'N/A'}
                    </Text>
                    <Text style={styles.waypointSail}>
                      📏 {index < plannedRoute.waypoints.length - 1 && item.legDistance ? `${item.legDistance.toFixed(1)} nm to next waypoint` : '0 nm'}
                    </Text>
                    {/* Reefing recommendation */}
                    {!item.useEngine && item.weatherForecast && item.weatherForecast.windSpeed >= 15 && (() => {
                      const { mainReef, headsailReef } = getReefingRecommendation(item.weatherForecast!.windSpeed);
                      return (
                        <Text style={[styles.waypointSail, { color: item.weatherForecast!.windSpeed >= 25 ? '#D32F2F' : item.weatherForecast!.windSpeed >= 20 ? '#E65100' : '#F57F17' }]}>
                          ⛵ Reef: {mainReef.label} + {headsailReef.label}
                        </Text>
                      );
                    })()}
                    {/* Preventer recommendation */}
                    {item.usePreventer && (
                      <View style={{ backgroundColor: '#FFF3E0', padding: 6, borderRadius: 4, marginTop: 4 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: '#E65100' }}>
                          🔗 USE PREVENTER
                        </Text>
                        <Text style={{ fontSize: 11, color: '#BF360C', marginTop: 2 }}>
                          {item.preventerReason}
                        </Text>
                      </View>
                    )}
                    {/* Comfort routing note (Mixed / Comfort mode) */}
                    {item.routingNote ? (
                      <View style={{ backgroundColor: '#E8F5E9', padding: 6, borderRadius: 4, marginTop: 4 }}>
                        <Text style={{ fontSize: 11, color: '#1B5E20' }}>
                          🧭 {item.routingNote}{item.comfortLevel ? ` · ride: ${item.comfortLevel}` : ''}
                        </Text>
                      </View>
                    ) : null}
                    {/* Throttle indicator — speed reduced for daylight arrival */}
                    {item.isThrottled && (
                      <View style={{ backgroundColor: '#E3F2FD', padding: 6, borderRadius: 4, marginTop: 4 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: '#1565C0' }}>
                          🐢 THROTTLED — {item.throttledSpeed?.toFixed(1)} kts
                        </Text>
                        <Text style={{ fontSize: 11, color: '#0D47A1', marginTop: 2 }}>
                          Speed reduced to ensure daylight arrival at destination
                        </Text>
                      </View>
                    )}
                    {/* Heave-To indicator — waiting for daylight */}
                    {item.isHeaveTo && (
                      <View style={{ backgroundColor: '#F3E5F5', padding: 6, borderRadius: 4, marginTop: 4 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: '#6A1B9A' }}>
                          ⚓ HEAVE-TO — Waiting {item.heaveToWaitHours?.toFixed(1)}h for daylight
                        </Text>
                        <Text style={{ fontSize: 11, color: '#4A148C', marginTop: 2 }}>
                          Boat heaves-to here until daylight, then sails remaining distance at full speed
                        </Text>
                      </View>
                    )}
                    {/* Storm handling recommendation */}
                    {item.stormHandling && item.stormHandling.severity !== 'normal' && (
                      <View style={{ backgroundColor: item.stormHandling.severity === 'danger' ? '#FFEBEE' : '#FFF8E1', padding: 8, borderRadius: 6, marginTop: 4, borderLeftWidth: 3, borderLeftColor: item.stormHandling.severity === 'danger' ? '#D32F2F' : '#F57C00' }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: item.stormHandling.severity === 'danger' ? '#B71C1C' : '#E65100' }}>
                          ⛈️ {item.stormHandling.label}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#555', marginTop: 3 }}>
                          {item.stormHandling.reason}
                        </Text>
                        {item.stormHandling.details.slice(0, 3).map((detail, dIdx) => (
                          <Text key={dIdx} style={{ fontSize: 10, color: '#777', marginTop: 2 }}>
                            • {detail}
                          </Text>
                        ))}
                      </View>
                    )}
                    {item.estimatedArrival && (
                      <Text style={styles.waypointEta}>
                        {index === 0 ? 'Depart time:' : index === plannedRoute.waypoints.length - 1 ? '(ETA) Arrival time:' : 'ETA:'} {new Date(item.estimatedArrival).toLocaleString()}
                      </Text>
                    )}
                  </View>
                )}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.button, styles.exportButton]}
                  onPress={exportToRouteTab}
                >
                  <Text style={styles.buttonText}>Export to Route Tab</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton]}
                  onPress={() => setShowWaypointsModal(false)}
                >
                  <Text style={styles.buttonText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </Modal>

      {/* ===== SAVED ROUTES MODAL ===== */}
      <SavedRoutesModal
        visible={showSavedRoutesModal}
        onClose={() => setShowSavedRoutesModal(false)}
        userId={user?.id}
        onLoadRoute={(route) => {
          loadRouteFromProfile(route);
        }}
      />

      {/* ===== STORM ALERT MODAL ===== */}
      <Modal visible={showStormAlert} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#FFF', borderRadius: 12, maxHeight: '80%' }}>
            <View style={{ backgroundColor: '#B71C1C', padding: 16, borderTopLeftRadius: 12, borderTopRightRadius: 12 }}>
              <Text style={{ color: '#FFF', fontSize: 18, fontWeight: 'bold' }}>⛈️ STORM CONDITIONS DETECTED</Text>
              <Text style={{ color: '#FFCDD2', fontSize: 13, marginTop: 4 }}>Lagoon 440 Heavy Weather Handling</Text>
            </View>
            <ScrollView style={{ padding: 16, maxHeight: 400 }}>
              {stormHandlingAlerts.map((alert, idx) => (
                <View key={idx} style={{ marginBottom: 16, padding: 12, backgroundColor: alert.severity === 'critical' ? '#FFEBEE' : '#FFF3E0', borderRadius: 8, borderLeftWidth: 4, borderLeftColor: alert.severity === 'critical' ? '#D32F2F' : '#F57C00' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#333' }}>
                    {alert.stormHandling?.label || 'STORM'}
                  </Text>
                  <Text style={{ fontSize: 13, color: '#555', marginTop: 4 }}>
                    {alert.stormHandling?.reason || alert.message}
                  </Text>
                  {alert.stormHandling?.details && alert.stormHandling.details.length > 0 && (
                    <View style={{ marginTop: 8 }}>
                      {alert.stormHandling.details.map((detail, dIdx) => (
                        <Text key={dIdx} style={{ fontSize: 12, color: '#666', marginTop: 2 }}>
                          • {detail}
                        </Text>
                      ))}
                    </View>
                  )}
                </View>
              ))}
            </ScrollView>
            <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: '#EEE' }}>
              <TouchableOpacity
                style={{ backgroundColor: '#D32F2F', padding: 14, borderRadius: 8, alignItems: 'center' }}
                onPress={() => setShowStormAlert(false)}
              >
                <Text style={{ color: '#FFF', fontWeight: 'bold', fontSize: 15 }}>Acknowledged</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ===== STORM REROUTE CONFIRMATION MODAL (>24hr deviation) ===== */}
      <Modal visible={showRerouteDialog} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#FFF', borderRadius: 12, maxHeight: '85%' }}>
            <View style={{ backgroundColor: '#E65100', padding: 16, borderTopLeftRadius: 12, borderTopRightRadius: 12 }}>
              <Text style={{ color: '#FFF', fontSize: 18, fontWeight: 'bold' }}>⚠️ ROUTE CHANGE REQUIRED</Text>
              <Text style={{ color: '#FFE0B2', fontSize: 13, marginTop: 4 }}>
                New route deviates more than 24 hours — your approval is needed
              </Text>
            </View>
            <ScrollView style={{ padding: 16, maxHeight: 350 }}>
              <View style={{ backgroundColor: '#FFF3E0', padding: 12, borderRadius: 8, marginBottom: 12 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#E65100' }}>
                  Time Deviation: {rerouteDeviationHours.toFixed(1)} hours
                </Text>
                <Text style={{ fontSize: 12, color: '#BF360C', marginTop: 4 }}>
                  Sailing Mode: {sailingMode.charAt(0).toUpperCase() + sailingMode.slice(1)}
                </Text>
              </View>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#333', marginBottom: 8 }}>Storm Conditions:</Text>
              <Text style={{ fontSize: 12, color: '#555', lineHeight: 18 }}>{rerouteAlertSummary}</Text>

              {pendingReroute && (
                <View style={{ marginTop: 12 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#333', marginBottom: 6 }}>New Route Summary:</Text>
                  <Text style={{ fontSize: 12, color: '#555' }}>
                    {pendingReroute.waypoints.length} waypoints • {pendingReroute.name}
                  </Text>
                  {pendingReroute.waypoints.filter(wp => wp.stormHandling && wp.stormHandling.severity !== 'normal').map((wp, i) => (
                    <View key={i} style={{ marginTop: 6, padding: 8, backgroundColor: wp.stormHandling?.severity === 'danger' ? '#FFEBEE' : '#FFF8E1', borderRadius: 6 }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: '#333' }}>{wp.name}: {wp.stormHandling?.label}</Text>
                      <Text style={{ fontSize: 11, color: '#666' }}>{wp.stormHandling?.reason}</Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
            <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: '#EEE', flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#E0E0E0', padding: 14, borderRadius: 8, alignItems: 'center' }}
                onPress={rejectStormReroute}
              >
                <Text style={{ fontWeight: 'bold', color: '#333', fontSize: 14 }}>Keep Current Route</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#E65100', padding: 14, borderRadius: 8, alignItems: 'center' }}
                onPress={acceptStormReroute}
              >
                <Text style={{ fontWeight: 'bold', color: '#FFF', fontSize: 14 }}>Accept New Route</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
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
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  simulationButton: {
    backgroundColor: '#9C27B0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  simulationButtonText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },
  simulationButtonRunning: {
    backgroundColor: '#F44336',
  },
  simulationStatus: {
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginTop: 12,
  },
  simStatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  simStatLabel: {
    fontSize: 12,
    color: '#666',
  },
  simStatValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#333',
  },
  alertsContainer: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  alertsTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#E65100',
    marginBottom: 8,
  },
  alertItem: {
    padding: 8,
    borderRadius: 4,
    marginBottom: 6,
  },
  alertType: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#D32F2F',
    marginBottom: 2,
  },
  alertMessage: {
    fontSize: 11,
    color: '#333',
  },
  loadButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  loadButtonText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },
  labelButtons: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  coordDisplay: {
    fontSize: 11,
    color: '#666',
    marginTop: 4,
    fontStyle: 'italic',
  },
  reverseButton: {
    backgroundColor: '#FF9800',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  reverseButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  topBar: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    gap: 8,
  },
  topBarTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F3A5F',
  },
  exampleButton: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  exampleButtonText: {
    color: '#1B5E20',
    fontWeight: '600',
    fontSize: 13,
  },
  recommendButton: {
    marginLeft: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#E3F2FD',
    borderColor: '#90CAF9',
    borderWidth: 1,
    borderRadius: 4,
  },
  recommendButtonText: {
    color: '#0D47A1',
    fontWeight: '600',
    fontSize: 12,
  },
  recommendBox: {
    backgroundColor: '#F1F8FF',
    borderLeftWidth: 3,
    borderLeftColor: '#0066CC',
    padding: 8,
    borderRadius: 4,
    marginBottom: 6,
  },
  recommendTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0D47A1',
  },
  subsection: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  helpButton: {
    backgroundColor: '#9E9E9E',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    marginRight: 6,
  },
  helpButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  gpsButton: {
    backgroundColor: '#00ACC1',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    marginRight: 6,
  },
  gpsButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  coordRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 4,
    padding: 12,
    fontSize: 14,
    backgroundColor: '#FAFAFA',
  },
  coordInput: {
    flex: 1,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  inputGroup: {
    flex: 1,
  },
  thresholdInput: {
    width: 80,
  },
  radioGroup: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  radioButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 2,
    borderColor: '#DDD',
    borderRadius: 8,
    backgroundColor: '#FAFAFA',
  },
  radioButtonSelected: {
    borderColor: '#0066CC',
    backgroundColor: '#E3F2FD',
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#0066CC',
    marginRight: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#0066CC',
  },
  radioLabel: {
    fontSize: 14,
    color: '#333',
    fontWeight: '600',
  },
  helpText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
  },
  disclaimerNote: {
    fontSize: 12,
    color: '#B71C1C',
    marginTop: 6,
    marginBottom: 4,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  weatherButton: {
    backgroundColor: '#00ACC1',
  },
  planButton: {
    backgroundColor: '#FF6F00',
  },
  buttonDisabled: {
    backgroundColor: '#AAA',
  },
  buttonIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  actionButtonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    minWidth: 150,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  weatherAreaInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  weatherAreaText: {
    fontSize: 12,
    color: '#666',
  },
  weatherMapContainer: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
  },
  weatherMapTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 10,
    textAlign: 'center',
  },
  weatherMapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 12,
  },
  weatherMapPoint: {
    alignItems: 'center',
    width: 58,
  },
  weatherMapDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginBottom: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weatherMapDotStale: {
    opacity: 0.55,
    borderWidth: 2,
    borderColor: '#999',
    borderStyle: 'dashed',
  },
  weatherMapDay: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
    lineHeight: 16,
  },
  weatherMapMonth: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 11,
  },
  weatherMapWind: {
    fontSize: 11,
    fontWeight: '700',
    color: '#333',
  },
  weatherMapLabel: {
    fontSize: 10,
    color: '#666',
  },
  weatherMapLegend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#DDD',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 4,
  },
  legendLabel: {
    fontSize: 10,
    color: '#666',
  },
  weatherStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  weatherStat: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#E3F2FD',
    padding: 12,
    borderRadius: 4,
    alignItems: 'center',
  },
  weatherStatLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  weatherStatValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  suggestedStartBox: {
    backgroundColor: '#FFF3E0',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  suggestedStartTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#E65100',
    marginBottom: 10,
    textAlign: 'center',
  },
  suggestedStartContent: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 8,
  },
  suggestedStartItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  suggestedStartIcon: {
    fontSize: 16,
  },
  suggestedStartLabel: {
    fontSize: 13,
    color: '#666',
  },
  suggestedStartValue: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#E65100',
  },
  suggestedStartHint: {
    fontSize: 11,
    color: '#999',
    textAlign: 'center',
    fontStyle: 'italic',
  },
  recommendationBox: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#E8F5E9',
    borderRadius: 4,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  recommendationTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2E7D32',
    marginBottom: 8,
  },
  // Modal styles
  modalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#0066CC',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  closeButton: {
    fontSize: 24,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  routeInfo: {
    padding: 16,
    fontSize: 14,
    color: '#666',
    backgroundColor: '#F5F5F5',
  },
  waypointItem: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
  },
  waypointHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  waypointName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  engineBadge: {
    backgroundColor: '#FF5722',
    color: '#FFFFFF',
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: 'bold',
  },
  waypointCoords: {
    fontSize: 12,
    color: '#666',
    marginBottom: 2,
  },
  waypointSail: {
    fontSize: 12,
    color: '#0066CC',
    marginBottom: 2,
  },
  waypointEta: {
    fontSize: 11,
    color: '#999',
  },
  waypointWeather: {
    backgroundColor: '#F0F7FF',
    padding: 8,
    borderRadius: 6,
    marginVertical: 6,
  },
  waypointWeatherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  waypointWeatherIcon: {
    fontSize: 14,
    marginRight: 6,
    width: 20,
  },
  waypointWeatherText: {
    fontSize: 12,
    color: '#333',
  },
  waypointTide: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  waypointTideText: {
    fontSize: 12,
    color: '#00796B',
    fontWeight: '500',
  },
  modalActions: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
  },
  exportButton: {
    flex: 1,
    backgroundColor: '#4CAF50',
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#2196F3',
  },
  noRoutesText: {
    padding: 20,
    textAlign: 'center',
    color: '#666',
    fontSize: 14,
  },
  savedRouteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
  },
  savedRouteContent: {
    flex: 1,
  },
  savedRouteName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  savedRouteInfo: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  savedRouteTimestamp: {
    fontSize: 11,
    color: '#999',
    marginTop: 2,
    fontStyle: 'italic',
  },
  deleteRouteButton: {
    backgroundColor: '#F44336',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    marginLeft: 12,
  },
  deleteRouteButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  // Map styles
  mapContainer: {
    height: 300,
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 12,
  },
  map: {
    flex: 1,
  },
  mapHint: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    marginTop: 8,
  },
  // Reroute Modal styles
  rerouteModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  rerouteModalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    maxWidth: 340,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  rerouteModalIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  rerouteModalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#D32F2F',
    marginBottom: 12,
    textAlign: 'center',
  },
  rerouteModalMessage: {
    fontSize: 14,
    color: '#333',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  rerouteModalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  rerouteModalButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
  },
  rerouteModalButtonNo: {
    backgroundColor: '#9E9E9E',
  },
  rerouteModalButtonYes: {
    backgroundColor: '#4CAF50',
  },
  rerouteModalButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  // Weather Alert Popup styles
  weatherAlertOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  weatherAlertContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    maxWidth: 360,
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    position: 'relative',
  },
  weatherAlertCloseButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  weatherAlertCloseText: {
    fontSize: 18,
    color: '#666',
    fontWeight: 'bold',
  },
  weatherAlertIcon: {
    fontSize: 56,
    marginBottom: 12,
    marginTop: 8,
  },
  weatherAlertTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#D32F2F',
    marginBottom: 8,
    textAlign: 'center',
  },
  weatherAlertType: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#FF5722',
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: '#FFF3E0',
    borderRadius: 12,
  },
  weatherAlertMessage: {
    fontSize: 14,
    color: '#333',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 16,
  },
  weatherAlertLocation: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 8,
    width: '100%',
  },
  weatherAlertLocationIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  weatherAlertLocationText: {
    fontSize: 12,
    color: '#1565C0',
    fontWeight: '500',
  },
  weatherAlertAutoClose: {
    fontSize: 11,
    color: '#999',
    fontStyle: 'italic',
    marginTop: 12,
    marginBottom: 16,
  },
  weatherAlertAckButton: {
    backgroundColor: '#2196F3',
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 8,
    minWidth: 150,
    alignItems: 'center',
  },
  weatherAlertAckButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  // Responsive container for Start and Destination points
  pointContainer: {
    marginBottom: 16,
  },
  // Updated map button styling
  mapButton: {
    backgroundColor: '#4CAF50',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 4,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 110,
  },
  mapButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pickDateButton: {
    marginLeft: 10,
    padding: 10,
    backgroundColor: '#0066CC',
    borderRadius: 4,
  },
  pickDateButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  datePickerContainer: {
    padding: 20,
    alignItems: 'center',
  },
  datePickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    width: '80%',
    justifyContent: 'space-between',
  },
  datePickerLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    width: 60,
  },
  datePickerButton: {
    width: 40,
    height: 40,
    backgroundColor: '#FF9800',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePickerButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  datePickerValue: {
    fontSize: 18,
    fontWeight: 'bold',
    minWidth: 50,
    textAlign: 'center',
  },
  confirmDateButton: {
    backgroundColor: '#0066CC',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 4,
    marginTop: 20,
  },
  confirmDateButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export default SailingScreenEnhanced;
