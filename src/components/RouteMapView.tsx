// Interactive Route Map Visualization Component
// Shows waypoints with relative coordinates, dashed connections, and zoom support

import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Switch,
} from 'react-native';
import Svg, {
  Circle,
  Line,
  Text as SvgText,
  G,
  Polygon,
  Rect,
  Path,
} from 'react-native-svg';
import { Waypoint } from '../types/sailing';
import GoogleRouteMap from './maps/GoogleRouteMap';
import WaypointConditionsPanel from './WaypointConditionsPanel';
import { isGoogleMapsAvailable } from '../config/maps';
import { chartTransform, nextZoom, sailingModeLabel, screenBearing } from '../utils/chartView';
import { waypointConditions } from '../utils/waypointConditions';

type MapProvider = 'google' | 'chart';

interface RouteMapViewProps {
  waypoints: Waypoint[];
  routeName: string;
  /** The sailing mode the route was planned with (comfort, speed or mixed), shown in the title line */
  sailingMode?: string;
  currentWaypointIndex?: number;
  simulatedPosition?: { latitude: number; longitude: number };
  stormLocations?: Array<{ lat: number; lon: number; type: 'storm' | 'squall' }>;
  // Tracking/Simulation controls
  trackingRunning?: boolean; // Real GPS tracking mode
  simulationRunning?: boolean; // Simulation mode
  simulationCompleted?: boolean;
  simulationHour?: number;
  windDirection?: number;
  windSpeed?: number;
  onStartTracking?: () => void; // Start real GPS tracking
  onStopTracking?: () => void; // Stop real GPS tracking
  onStartSimulation?: () => void;
  onStopSimulation?: () => void;
}

const INITIAL_ZOOM = 1;
const MAP_SIZE = 300;
const PADDING = 40;

// Calculate simulated date/time from hour offset
function getSimulatedDateTime(hour: number): { date: string; time: string } {
  const startDate = new Date();
  const simDate = new Date(startDate.getTime() + hour * 60 * 60 * 1000);

  const dateStr = simDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const timeStr = simDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  return { date: dateStr, time: timeStr };
}

export default function RouteMapView({
  waypoints,
  routeName,
  sailingMode,
  currentWaypointIndex = 0,
  simulatedPosition,
  stormLocations = [],
  trackingRunning = false,
  simulationRunning = false,
  simulationCompleted = false,
  simulationHour = 0,
  windDirection = 0,
  windSpeed = 0,
  onStartTracking,
  onStopTracking,
  onStartSimulation,
  onStopSimulation,
}: RouteMapViewProps) {
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  // North Up (default) or Course Up: the direction of travel at the selected waypoint up (v3.1.4)
  const [northUp, setNorthUp] = useState(true);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isSimulationMode, setIsSimulationMode] = useState(true); // Toggle between Real and Simulation
  // Google Maps is the default map when a key is configured; the built-in chart needs no
  // network and remains available as an offline fallback (and is used automatically if
  // Google Maps fails to load).
  const googleAvailable = useMemo(() => isGoogleMapsAvailable(), []);
  const [mapProvider, setMapProvider] = useState<MapProvider>(googleAvailable ? 'google' : 'chart');
  const [googleError, setGoogleError] = useState<string | null>(null);
  // Waypoint whose planned conditions and wind rose are shown on the left (v3.1.2)
  const [selectedWaypoint, setSelectedWaypoint] = useState(currentWaypointIndex);
  useEffect(() => {
    // A new route starts at its first waypoint; keep the selection inside the route
    setSelectedWaypoint((i) => (i < waypoints.length ? i : 0));
  }, [waypoints]);

  // Calculate bounds and scale
  const { bounds, scale, mapPoints, gridLines } = useMemo(() => {
    if (waypoints.length === 0) {
      return {
        bounds: { minLat: 0, maxLat: 1, minLon: 0, maxLon: 1 },
        scale: 1,
        mapPoints: [],
        gridLines: { horizontal: [], vertical: [] },
      };
    }

    // Find bounds
    let minLat = waypoints[0].latitude;
    let maxLat = waypoints[0].latitude;
    let minLon = waypoints[0].longitude;
    let maxLon = waypoints[0].longitude;

    waypoints.forEach(wp => {
      minLat = Math.min(minLat, wp.latitude);
      maxLat = Math.max(maxLat, wp.latitude);
      minLon = Math.min(minLon, wp.longitude);
      maxLon = Math.max(maxLon, wp.longitude);
    });

    // Add padding to bounds: 20 nautical miles on each side
    // 1 nautical mile ≈ 1/60 degree latitude, longitude adjusted by cos(lat)
    const NM_PADDING = 20;
    const latPaddingDeg = NM_PADDING / 60; // ~0.333 degrees
    const avgLat = (minLat + maxLat) / 2;
    const lonPaddingDeg = NM_PADDING / (60 * Math.cos(avgLat * Math.PI / 180)) || latPaddingDeg;
    minLat -= latPaddingDeg;
    maxLat += latPaddingDeg;
    minLon -= lonPaddingDeg;
    maxLon += lonPaddingDeg;

    // Calculate scale (pixels per degree)
    const latRange = maxLat - minLat;
    const lonRange = maxLon - minLon;
    const drawableSize = MAP_SIZE - PADDING * 2;

    // Use the smaller scale to fit both dimensions
    const latScale = drawableSize / latRange;
    const lonScale = drawableSize / lonRange;
    const finalScale = Math.min(latScale, lonScale);

    // Convert waypoints to map coordinates
    // North is up, so higher latitude = lower Y
    const mapPoints = waypoints.map((wp, idx) => {
      const x = PADDING + (wp.longitude - minLon) * finalScale;
      const y = PADDING + (maxLat - wp.latitude) * finalScale; // Invert Y for north-up
      return {
        x,
        y,
        waypoint: wp,
        index: idx,
        isSailing: !wp.useEngine,
      };
    });

    // Generate grid lines
    const gridStep = Math.ceil((maxLat - minLat) / 4 * 10) / 10; // Round to 0.1 degree
    const horizontal: number[] = [];
    const vertical: number[] = [];

    for (let lat = Math.floor(minLat); lat <= Math.ceil(maxLat); lat += gridStep) {
      horizontal.push(lat);
    }
    for (let lon = Math.floor(minLon); lon <= Math.ceil(maxLon); lon += gridStep) {
      vertical.push(lon);
    }

    return {
      bounds: { minLat, maxLat, minLon, maxLon },
      scale: finalScale,
      mapPoints,
      gridLines: { horizontal, vertical },
    };
  }, [waypoints]);

  // Convert storm locations to map coordinates
  const stormPoints = useMemo(() => {
    if (!stormLocations.length || !bounds) return [];

    const drawableSize = MAP_SIZE - PADDING * 2;
    const latRange = bounds.maxLat - bounds.minLat;
    const lonRange = bounds.maxLon - bounds.minLon;
    const latScale = drawableSize / latRange;
    const lonScale = drawableSize / lonRange;
    const finalScale = Math.min(latScale, lonScale);

    return stormLocations.map(storm => ({
      x: PADDING + (storm.lon - bounds.minLon) * finalScale,
      y: PADDING + (bounds.maxLat - storm.lat) * finalScale,
      type: storm.type,
    }));
  }, [stormLocations, bounds]);

  // Convert simulated position to map coordinates
  const simPoint = useMemo(() => {
    if (!simulatedPosition || !bounds) return null;

    const drawableSize = MAP_SIZE - PADDING * 2;
    const latRange = bounds.maxLat - bounds.minLat;
    const lonRange = bounds.maxLon - bounds.minLon;
    const latScale = drawableSize / latRange;
    const lonScale = drawableSize / lonRange;
    const finalScale = Math.min(latScale, lonScale);

    return {
      x: PADDING + (simulatedPosition.longitude - bounds.minLon) * finalScale,
      y: PADDING + (bounds.maxLat - simulatedPosition.latitude) * finalScale,
    };
  }, [simulatedPosition, bounds]);

  // Create wind arrow path for a given position and direction
  const createWindArrow = (cx: number, cy: number, direction: number, size: number = 12) => {
    // Wind direction is where wind comes FROM, arrow should point in wind direction
    const angle = (direction - 90) * Math.PI / 180; // Convert to radians, -90 for SVG coordinates
    const tipX = cx + Math.cos(angle) * size;
    const tipY = cy + Math.sin(angle) * size;
    const baseX = cx - Math.cos(angle) * (size * 0.5);
    const baseY = cy - Math.sin(angle) * (size * 0.5);
    const leftX = baseX + Math.cos(angle + Math.PI / 2) * (size * 0.3);
    const leftY = baseY + Math.sin(angle + Math.PI / 2) * (size * 0.3);
    const rightX = baseX + Math.cos(angle - Math.PI / 2) * (size * 0.3);
    const rightY = baseY + Math.sin(angle - Math.PI / 2) * (size * 0.3);

    return `M ${tipX} ${tipY} L ${leftX} ${leftY} L ${rightX} ${rightY} Z`;
  };

  // Zoom in on the selected waypoint (v3.1.4: the buttons changed `zoom`, but the chart never
  // used it)
  const handleZoomIn = () => setZoom((prev) => nextZoom(prev, 'in'));
  const handleZoomOut = () => setZoom((prev) => nextZoom(prev, 'out'));

  const handleReset = () => {
    setZoom(INITIAL_ZOOM);
    setPanOffset({ x: 0, y: 0 });
  };

  // Format coordinate for display
  const formatCoord = (value: number, isLat: boolean): string => {
    const abs = Math.abs(value);
    const dir = isLat ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
    return `${abs.toFixed(1)}°${dir}`;
  };

  // Get simulated date/time
  const simDateTime = getSimulatedDateTime(simulationHour);

  // Chart view: zoom around the selected waypoint, North Up or Course Up
  const course = waypoints.length ? waypointConditions(waypoints, selectedWaypoint)?.heading ?? 0 : 0;
  const courseUp = northUp ? null : course;
  const focusPoint = zoom > 1 && mapPoints[selectedWaypoint] ? mapPoints[selectedWaypoint] : { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  const view = chartTransform({ size: MAP_SIZE, zoom, focus: focusPoint, courseUp });
  const points = mapPoints.map((p) => ({ ...p, ...view(p) }));
  const storms = stormPoints.map((p) => ({ ...p, ...view(p) }));
  const boat = simPoint ? view(simPoint) : null;
  const northOnScreen = screenBearing(0, courseUp);
  const plainChart = northUp && zoom === 1; // grid labels and S/E/W only on the plain chart

  if (waypoints.length < 2) {
    return (
      <View style={styles.container}>
        <Text style={styles.emptyText}>Plan a route to see the map</Text>
        {onStartSimulation && (
          <TouchableOpacity
            style={[styles.simButton, styles.simButtonDisabled]}
            disabled={true}
          >
            <Text style={styles.simButtonText}>Run Simulation</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header with simulation status */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          {/* One line (v3.1.4): Route Map - Route: from → to - N waypoints, <mode> sailing */}
          <Text style={styles.titleLine} testID="route-map-title">
            <Text style={styles.titleMap}>Route Map</Text>
            <Text style={styles.title}>
              {' - '}Route: {formatCoord(waypoints[0].latitude, true)}, {formatCoord(waypoints[0].longitude, false)} → {formatCoord(waypoints[waypoints.length - 1].latitude, true)}, {formatCoord(waypoints[waypoints.length - 1].longitude, false)}
            </Text>
            <Text style={styles.subtitle}>
              {' - '}{waypoints.length} waypoints{sailingModeLabel(sailingMode) ? `, ${sailingModeLabel(sailingMode)} sailing` : ''}
            </Text>
          </Text>
        </View>
        {simulationRunning && (
          <View style={styles.simStatus}>
            <View style={styles.simStatusDot} />
            <Text style={styles.simStatusText}>SIM</Text>
          </View>
        )}
        {trackingRunning && (
          <View style={[styles.simStatus, styles.trackingStatus]}>
            <View style={[styles.simStatusDot, styles.trackingStatusDot]} />
            <Text style={[styles.simStatusText, styles.trackingStatusText]}>GPS</Text>
          </View>
        )}
      </View>

      {/* Simulation Date/Time Display */}
      {simulationRunning && (
        <View style={styles.dateTimeBar}>
          <View style={styles.dateTimeItem}>
            <Text style={styles.dateTimeLabel}>Date:</Text>
            <Text style={styles.dateTimeValue}>{simDateTime.date}</Text>
          </View>
          <View style={styles.dateTimeItem}>
            <Text style={styles.dateTimeLabel}>Time:</Text>
            <Text style={styles.dateTimeValue}>{simDateTime.time}</Text>
          </View>
          <View style={styles.dateTimeItem}>
            <Text style={styles.dateTimeLabel}>Hour:</Text>
            <Text style={styles.dateTimeValue}>{simulationHour}h</Text>
          </View>
          <View style={styles.dateTimeItem}>
            <Text style={styles.dateTimeLabel}>Wind:</Text>
            <Text style={styles.dateTimeValue}>{windSpeed.toFixed(0)}kts @ {windDirection.toFixed(0)}°</Text>
          </View>
        </View>
      )}

      {/* Map provider selector */}
      {googleAvailable && (
        <View style={styles.providerToggle}>
          {(['google', 'chart'] as MapProvider[]).map((p) => (
            <TouchableOpacity
              key={p}
              style={[styles.providerButton, mapProvider === p && styles.providerButtonActive]}
              onPress={() => setMapProvider(p)}
              accessibilityRole="button"
              accessibilityState={{ selected: mapProvider === p }}
            >
              <Text style={[styles.providerButtonText, mapProvider === p && styles.providerButtonTextActive]}>
                {p === 'google' ? 'Google Map' : 'Chart (offline)'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {googleError && mapProvider === 'chart' && (
        <Text style={styles.providerError}>Google Maps unavailable ({googleError}) - showing offline chart.</Text>
      )}

      {/* v3.1.4: the wind rose at the selected waypoint (left); its conditions above the map
          (right); stacked on narrow screens */}
      <View style={styles.mapRow}>
      {waypoints.length > 0 && (
        <View style={styles.conditionsSide}>
          <WaypointConditionsPanel waypoints={waypoints} selectedIndex={selectedWaypoint} onSelect={setSelectedWaypoint} part="rose" />
        </View>
      )}
      <View style={styles.mapSide}>
      {waypoints.length > 0 && (
        <View style={styles.conditionsDetails}>
          <WaypointConditionsPanel waypoints={waypoints} selectedIndex={selectedWaypoint} onSelect={setSelectedWaypoint} part="details" />
        </View>
      )}
      {/* Map */}
      {mapProvider === 'google' ? (
        <>
        <View style={styles.googleNorthUp}>
          <Text style={styles.northUpText}>North Up</Text>
          <Switch value={northUp} onValueChange={setNorthUp} accessibilityLabel="North Up: off shows the direction of travel up" testID="map-north-up" />
          {!northUp ? <Text style={styles.northUpText}>Course up {String(Math.round(course)).padStart(3, '0')}°</Text> : null}
        </View>
        <GoogleRouteMap
          heading={northUp ? 0 : course}
          waypoints={waypoints}
          currentWaypointIndex={currentWaypointIndex}
          boatPosition={simulatedPosition}
          stormLocations={stormLocations}
          onWaypointPress={setSelectedWaypoint}
          onError={(message) => {
            setGoogleError(message);
            setMapProvider('chart');
          }}
        />
        </>
      ) : (
      <View style={styles.mapWrapper}>
        <Svg
          width={MAP_SIZE}
          height={MAP_SIZE}
          viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}
          style={styles.svg}
        >
          {/* Background */}
          <Rect x="0" y="0" width={MAP_SIZE} height={MAP_SIZE} fill="#E8F4FD" />

          {/* Grid lines */}
          <G opacity={0.3}>
            {gridLines.horizontal.map((lat, idx) => {
              const y = PADDING + (bounds.maxLat - lat) * scale;
              if (y < PADDING || y > MAP_SIZE - PADDING) return null;
              const a = view({ x: PADDING, y });
              const b = view({ x: MAP_SIZE - PADDING, y });
              return (
                <G key={`h-${idx}`}>
                  <Line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="#90CAF9"
                    strokeWidth={0.5}
                  />
                  {plainChart ? <SvgText
                    x={PADDING - 5}
                    y={y}
                    fontSize={8}
                    fill="#666"
                    textAnchor="end"
                    alignmentBaseline="middle"
                  >
                    {formatCoord(lat, true)}
                  </SvgText> : null}
                </G>
              );
            })}
            {gridLines.vertical.map((lon, idx) => {
              const x = PADDING + (lon - bounds.minLon) * scale;
              if (x < PADDING || x > MAP_SIZE - PADDING) return null;
              const a = view({ x, y: PADDING });
              const b = view({ x, y: MAP_SIZE - PADDING });
              return (
                <G key={`v-${idx}`}>
                  <Line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="#90CAF9"
                    strokeWidth={0.5}
                  />
                  {plainChart ? <SvgText
                    x={x}
                    y={MAP_SIZE - PADDING + 12}
                    fontSize={8}
                    fill="#666"
                    textAnchor="middle"
                  >
                    {formatCoord(lon, false)}
                  </SvgText> : null}
                </G>
              );
            })}
          </G>

          {/* Route lines - dashed, blue for sailing, green for motor */}
          {points.slice(0, -1).map((point, idx) => {
            const nextPoint = points[idx + 1];
            const isSailing = nextPoint.isSailing;
            return (
              <Line
                key={`line-${idx}`}
                x1={point.x}
                y1={point.y}
                x2={nextPoint.x}
                y2={nextPoint.y}
                stroke={isSailing ? '#2196F3' : '#4CAF50'}
                strokeWidth={2.5}
                strokeDasharray={isSailing ? '8,4' : '4,4'}
                strokeLinecap="round"
              />
            );
          })}

          {/* Storm/Squall markers */}
          {storms.map((storm, idx) => (
            <G key={`storm-${idx}`}>
              {storm.type === 'storm' ? (
                <G>
                  <Circle
                    cx={storm.x}
                    cy={storm.y}
                    r={12}
                    fill="rgba(244, 67, 54, 0.3)"
                    stroke="#F44336"
                    strokeWidth={2}
                  />
                  <SvgText
                    x={storm.x}
                    y={storm.y + 4}
                    fontSize={14}
                    fill="#F44336"
                    textAnchor="middle"
                  >
                    ⚡
                  </SvgText>
                </G>
              ) : (
                <G>
                  <Circle
                    cx={storm.x}
                    cy={storm.y}
                    r={10}
                    fill="rgba(255, 152, 0, 0.3)"
                    stroke="#FF9800"
                    strokeWidth={2}
                  />
                  <SvgText
                    x={storm.x}
                    y={storm.y + 4}
                    fontSize={12}
                    fill="#FF9800"
                    textAnchor="middle"
                  >
                    💨
                  </SvgText>
                </G>
              )}
            </G>
          ))}

          {/* Waypoint markers with wind arrows */}
          {points.map((point, idx) => {
            const isStart = idx === 0;
            const isEnd = idx === points.length - 1;
            const isCurrent = idx === currentWaypointIndex;

            let fillColor = '#2196F3'; // Default blue
            if (isStart) fillColor = '#4CAF50'; // Green for start
            else if (isEnd) fillColor = '#F44336'; // Red for end

            const radius = isCurrent ? 10 : 8;
            const isSelected = idx === selectedWaypoint;

            return (
              <G
                key={`wp-${idx}`}
                onPress={() => setSelectedWaypoint(idx)}
                {...({ onClick: () => setSelectedWaypoint(idx), style: { cursor: 'pointer' } } as any)}
              >
                {/* Selected waypoint: its conditions are shown on the left */}
                {isSelected && (
                  <Circle cx={point.x} cy={point.y} r={radius + 7} fill="#FFD54F" fillOpacity={0.45} stroke="#F57F17" strokeWidth={2} />
                )}
                {/* Outer ring for current waypoint */}
                {isCurrent && (
                  <Circle
                    cx={point.x}
                    cy={point.y}
                    r={14}
                    fill="none"
                    stroke={fillColor}
                    strokeWidth={2}
                    opacity={0.5}
                  />
                )}
                {/* Main circle */}
                <Circle
                  cx={point.x}
                  cy={point.y}
                  r={radius}
                  fill={fillColor}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                {/* Waypoint number */}
                <SvgText
                  x={point.x}
                  y={point.y + 3}
                  fontSize={10}
                  fill="#FFFFFF"
                  textAnchor="middle"
                  fontWeight="bold"
                >
                  {idx + 1}
                </SvgText>
                {/* Waypoint name label */}
                <SvgText
                  x={point.x}
                  y={point.y - 14}
                  fontSize={9}
                  fill="#333"
                  textAnchor="middle"
                >
                  {point.waypoint.name.length > 12
                    ? point.waypoint.name.substring(0, 10) + '...'
                    : point.waypoint.name}
                </SvgText>
                {/* Wind arrow at current waypoint during simulation */}
                {simulationRunning && isCurrent && windDirection > 0 && (
                  <Path
                    d={createWindArrow(point.x + 20, point.y, windDirection, 10)}
                    fill="#FF5722"
                    stroke="#FFFFFF"
                    strokeWidth={1}
                  />
                )}
              </G>
            );
          })}

          {/* Simulated boat position */}
          {boat && (
            <G>
              <Circle
                cx={boat.x}
                cy={boat.y}
                r={6}
                fill="#FF5722"
                stroke="#FFFFFF"
                strokeWidth={2}
              />
              {/* Boat icon - simple triangle pointing direction */}
              <Polygon
                points={`${boat.x},${boat.y - 8} ${boat.x - 5},${boat.y + 4} ${boat.x + 5},${boat.y + 4}`}
                fill="#FF5722"
                stroke="#FFFFFF"
                strokeWidth={1}
              />
              {/* Wind arrow at boat position */}
              {windDirection > 0 && (
                <Path
                  d={createWindArrow(boat.x + 15, boat.y - 10, windDirection, 8)}
                  fill="#9C27B0"
                  stroke="#FFFFFF"
                  strokeWidth={0.5}
                />
              )}
            </G>
          )}

          {/* Compass direction indicators */}
          <G>
            {/* North: the arrow points to true north (turned in Course Up) */}
            <G rotation={northOnScreen} origin={`${MAP_SIZE - 25}, 27`} testID="chart-north-arrow">
              <Polygon
                points={`${MAP_SIZE - 25},15 ${MAP_SIZE - 30},30 ${MAP_SIZE - 25},25 ${MAP_SIZE - 20},30`}
                fill={northUp ? '#333' : '#D32F2F'}
              />
            </G>
            <SvgText
              x={MAP_SIZE - 25}
              y={46}
              fontSize={10}
              fill={northUp ? '#333' : '#D32F2F'}
              textAnchor="middle"
              fontWeight="bold"
            >
              N
            </SvgText>
            {!northUp ? (
              <SvgText x={8} y={16} fontSize={10} fill="#1F3A5F" fontWeight="bold" testID="chart-course-up">
                Course up {String(Math.round(course)).padStart(3, '0')}°
              </SvgText>
            ) : null}
            {zoom > 1 ? (
              <SvgText x={8} y={northUp ? 16 : 29} fontSize={9} fill="#555">
                Zoom ×{zoom.toFixed(1)}
              </SvgText>
            ) : null}
            {plainChart ? (
            <>
            {/* South */}
            <SvgText
              x={MAP_SIZE / 2}
              y={MAP_SIZE - 2}
              fontSize={9}
              fill="#999"
              textAnchor="middle"
            >
              S
            </SvgText>
            {/* East */}
            <SvgText
              x={MAP_SIZE - 5}
              y={MAP_SIZE / 2 + 3}
              fontSize={9}
              fill="#999"
              textAnchor="end"
            >
              E
            </SvgText>
            {/* West */}
            <SvgText
              x={5}
              y={MAP_SIZE / 2 + 3}
              fontSize={9}
              fill="#999"
              textAnchor="start"
            >
              W
            </SvgText>
            </>
            ) : null}
          </G>

          {/* Scale indicator */}
          <G>
            <Line
              x1={PADDING}
              y1={MAP_SIZE - 15}
              x2={PADDING + 50}
              y2={MAP_SIZE - 15}
              stroke="#333"
              strokeWidth={2}
            />
            <Line
              x1={PADDING}
              y1={MAP_SIZE - 18}
              x2={PADDING}
              y2={MAP_SIZE - 12}
              stroke="#333"
              strokeWidth={2}
            />
            <Line
              x1={PADDING + 50}
              y1={MAP_SIZE - 18}
              x2={PADDING + 50}
              y2={MAP_SIZE - 12}
              stroke="#333"
              strokeWidth={2}
            />
            <SvgText
              x={PADDING + 25}
              y={MAP_SIZE - 5}
              fontSize={8}
              fill="#333"
              textAnchor="middle"
            >
              {scale > 0 ? `${(50 / (scale * zoom)).toFixed(2)}°` : ''}
            </SvgText>
          </G>
        </Svg>

        {/* Zoom controls */}
        <View style={styles.zoomControls}>
          <TouchableOpacity style={styles.zoomButton} onPress={handleZoomIn} accessibilityLabel="Zoom in on the selected waypoint" testID="chart-zoom-in">
            <Text style={styles.zoomButtonText}>+</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomButton} onPress={handleZoomOut} accessibilityLabel="Zoom out" testID="chart-zoom-out">
            <Text style={styles.zoomButtonText}>−</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomButton} onPress={handleReset} accessibilityLabel="Show the whole route" testID="chart-zoom-reset">
            <Text style={styles.zoomButtonText}>⟲</Text>
          </TouchableOpacity>
          {/* North Up (on) or Course Up (off) */}
          <View style={styles.northUp}>
            <Text style={styles.northUpText}>North Up</Text>
            <Switch value={northUp} onValueChange={setNorthUp} accessibilityLabel="North Up: off shows the direction of travel up" testID="chart-north-up" />
          </View>
        </View>
      </View>
      )}
      </View>
      </View>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#4CAF50' }]} />
          <Text style={styles.legendText}>Start</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: '#2196F3' }]} />
          <Text style={styles.legendText}>Sailing</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: '#4CAF50' }]} />
          <Text style={styles.legendText}>Motor</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#F44336' }]} />
          <Text style={styles.legendText}>End</Text>
        </View>
      </View>

      {/* Storm legend if storms present */}
      {stormLocations.length > 0 && (
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <Text style={{ fontSize: 12 }}>⚡</Text>
            <Text style={styles.legendText}>Storm</Text>
          </View>
          <View style={styles.legendItem}>
            <Text style={{ fontSize: 12 }}>💨</Text>
            <Text style={styles.legendText}>Squall</Text>
          </View>
        </View>
      )}

      {/* Run Mode Controls */}
      {(onStartSimulation || onStartTracking) && (
        <View style={styles.simButtonContainer}>
          {/* Mode Toggle */}
          <View style={styles.modeToggleContainer}>
            <Text style={[styles.modeLabel, !isSimulationMode && styles.modeLabelActive]}>
              Realtime
            </Text>
            <Switch
              value={isSimulationMode}
              onValueChange={(value) => {
                // Can only toggle when not running
                if (!simulationRunning && !trackingRunning) {
                  setIsSimulationMode(value);
                }
              }}
              trackColor={{ false: '#4CAF50', true: '#9C27B0' }}
              thumbColor={isSimulationMode ? '#7B1FA2' : '#388E3C'}
              disabled={simulationRunning || trackingRunning}
            />
            <Text style={[styles.modeLabel, isSimulationMode && styles.modeLabelActive]}>
              Simulation
            </Text>
          </View>

          {/* Mode Description */}
          <Text style={styles.modeDescription}>
            {isSimulationMode
              ? 'Run simulated weather scenarios with storms and squalls'
              : 'Track real sailing progress using GPS location'
            }
          </Text>

          {/* Completed State */}
          {simulationCompleted && !simulationRunning && isSimulationMode ? (
            <View style={styles.completedContainer}>
              <Text style={styles.completedText}>Simulation Complete</Text>
              <TouchableOpacity
                style={[styles.simButton, styles.simButtonRefresh]}
                onPress={onStartSimulation}
              >
                <Text style={styles.simButtonText}>Restart Simulation</Text>
              </TouchableOpacity>
            </View>
          ) : isSimulationMode ? (
            /* Simulation Mode Button */
            <TouchableOpacity
              style={[
                styles.simButton,
                simulationRunning ? styles.simButtonStop : styles.simButtonSimulation,
              ]}
              onPress={simulationRunning ? onStopSimulation : onStartSimulation}
            >
              {simulationRunning ? (
                <>
                  <ActivityIndicator color="#FFFFFF" size="small" style={{ marginRight: 8 }} />
                  <Text style={styles.simButtonText}>Stop Simulation</Text>
                </>
              ) : (
                <Text style={styles.simButtonText}>Run Simulation</Text>
              )}
            </TouchableOpacity>
          ) : (
            /* Real GPS Tracking Mode Button */
            <TouchableOpacity
              style={[
                styles.simButton,
                trackingRunning ? styles.simButtonStop : styles.simButtonStart,
              ]}
              onPress={trackingRunning ? onStopTracking : onStartTracking}
            >
              {trackingRunning ? (
                <>
                  <ActivityIndicator color="#FFFFFF" size="small" style={{ marginRight: 8 }} />
                  <Text style={styles.simButtonText}>Stop Tracking</Text>
                </>
              ) : (
                <Text style={styles.simButtonText}>Start Route</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  headerLeft: {
    flex: 1,
  },
  titleLine: {
    flexWrap: 'wrap',
  },
  titleMap: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  title: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#0066CC',
    flexWrap: 'wrap',
  },
  subtitle: {
    fontSize: 12,
    color: '#666',
  },
  simStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3E5F5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  trackingStatus: {
    backgroundColor: '#E8F5E9',
  },
  simStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#9C27B0',
    marginRight: 4,
  },
  trackingStatusDot: {
    backgroundColor: '#4CAF50',
  },
  trackingStatusText: {
    color: '#4CAF50',
  },
  simStatusText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#9C27B0',
  },
  dateTimeBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  dateTimeItem: {
    alignItems: 'center',
  },
  dateTimeLabel: {
    fontSize: 9,
    color: '#666',
  },
  dateTimeValue: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  providerToggle: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    padding: 3,
    marginBottom: 8,
  },
  providerButton: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  providerButtonActive: {
    backgroundColor: '#0066CC',
  },
  providerButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0066CC',
  },
  providerButtonTextActive: {
    color: '#FFFFFF',
  },
  providerError: {
    fontSize: 11,
    color: '#B71C1C',
    textAlign: 'center',
    marginBottom: 6,
  },
  mapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 10,
  },
  conditionsSide: {
    flexGrow: 1,
    flexBasis: 260,
    maxWidth: 340,
  },
  mapSide: {
    flexGrow: 2,
    flexBasis: 320,
  },
  conditionsDetails: {
    marginBottom: 8,
  },
  mapWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  svg: {
    backgroundColor: '#E8F4FD',
    borderRadius: 8,
  },
  zoomControls: {
    position: 'absolute',
    right: 10,
    top: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 8,
    padding: 4,
  },
  zoomButton: {
    width: 32,
    height: 32,
    backgroundColor: '#0066CC',
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 2,
  },
  zoomButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  googleNorthUp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  northUp: {
    alignItems: 'center',
    marginTop: 6,
  },
  northUpText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#1F3A5F',
    marginBottom: 2,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 8,
    gap: 16,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  legendLine: {
    width: 20,
    height: 3,
    borderRadius: 1,
  },
  legendText: {
    fontSize: 11,
    color: '#666',
  },
  coordInfo: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EEE',
  },
  coordText: {
    fontSize: 10,
    color: '#666',
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    padding: 40,
  },
  simButtonContainer: {
    marginTop: 12,
  },
  simButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  simButtonStart: {
    backgroundColor: '#4CAF50',
  },
  simButtonStop: {
    backgroundColor: '#F44336',
  },
  simButtonSimulation: {
    backgroundColor: '#9C27B0',
  },
  simButtonRefresh: {
    backgroundColor: '#2196F3',
  },
  simButtonDisabled: {
    backgroundColor: '#BDBDBD',
  },
  simButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  completedContainer: {
    alignItems: 'center',
  },
  completedText: {
    fontSize: 14,
    color: '#4CAF50',
    fontWeight: 'bold',
    marginBottom: 8,
  },
  modeToggleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    gap: 8,
  },
  modeLabel: {
    fontSize: 12,
    color: '#999',
    fontWeight: '500',
  },
  modeLabelActive: {
    color: '#333',
    fontWeight: 'bold',
  },
  modeDescription: {
    fontSize: 11,
    color: '#666',
    textAlign: 'center',
    marginBottom: 12,
    fontStyle: 'italic',
  },
});
