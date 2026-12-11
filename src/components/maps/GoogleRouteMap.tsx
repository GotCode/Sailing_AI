// Native (iOS / Android) Google map for the planned route.
// Uses react-native-maps with PROVIDER_GOOGLE. The API key is injected at build time by
// app.config.js (react-native-maps config plugin) — this requires a development or
// production build; Google provider on iOS does not work inside Expo Go.
import React, { useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { DEFAULT_MAP_TYPE } from '../../config/maps';
import {
  GoogleRouteMapProps,
  MAP_COLORS,
  buildHazards,
  buildMarkers,
  buildSegments,
  framingPoints,
} from './mapModel';

const EDGE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 };

export default function GoogleRouteMap({
  waypoints,
  currentWaypointIndex = 0,
  boatPosition,
  stormLocations = [],
  mapType = DEFAULT_MAP_TYPE,
  height = 360,
  onWaypointPress,
  heading = 0,
}: GoogleRouteMapProps) {
  const mapRef = useRef<MapView | null>(null);

  const markers = useMemo(() => buildMarkers(waypoints, currentWaypointIndex), [waypoints, currentWaypointIndex]);
  const segments = useMemo(() => buildSegments(waypoints), [waypoints]);
  const hazards = useMemo(() => buildHazards(stormLocations), [stormLocations]);
  const frame = useMemo(
    () => framingPoints({ waypoints, boatPosition: undefined, stormLocations }),
    // Re-frame when the route or hazards change, not on every boat position tick
    [waypoints, stormLocations]
  );

  // North Up / Course Up
  useEffect(() => {
    mapRef.current?.animateCamera?.({ heading }, { duration: 300 });
  }, [heading]);

  const fitRoute = () => {
    if (mapRef.current && frame.length > 0) {
      mapRef.current.fitToCoordinates(frame, { edgePadding: EDGE_PADDING, animated: true });
    }
  };

  useEffect(() => {
    // Small delay lets the native map finish layout before fitting
    const t = setTimeout(fitRoute, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  const initialRegion = frame.length
    ? {
        latitude: frame[0].latitude,
        longitude: frame[0].longitude,
        latitudeDelta: 1,
        longitudeDelta: 1,
      }
    : undefined;

  return (
    <View style={[styles.container, { height }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_GOOGLE}
        mapType={mapType === 'terrain' && Platform.OS === 'ios' ? 'standard' : mapType}
        initialRegion={initialRegion}
        onMapReady={fitRoute}
        showsUserLocation
        showsCompass
        showsScale
        rotateEnabled
        toolbarEnabled={false}
      >
        {segments.map((seg) => (
          <Polyline
            key={seg.id}
            coordinates={seg.path}
            strokeColor={seg.color}
            strokeWidth={3}
            lineDashPattern={seg.dashed}
            geodesic
          />
        ))}

        {hazards.map((hz) => (
          <Circle
            key={hz.id}
            center={hz.center}
            radius={hz.radiusMeters}
            strokeColor={hz.strokeColor}
            fillColor={hz.fillColor}
            strokeWidth={2}
          />
        ))}

        {markers.map((m) => (
          <Marker
            key={m.id}
            coordinate={m.position}
            title={m.title}
            description={m.description}
            pinColor={m.color}
            onPress={() => onWaypointPress?.(m.waypointIndex)}
          />
        ))}

        {boatPosition && (
          <Marker
            key="boat"
            coordinate={boatPosition}
            title="Boat position"
            pinColor={MAP_COLORS.boat}
            tracksViewChanges={false}
          />
        )}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#E8F4FD',
  },
});
