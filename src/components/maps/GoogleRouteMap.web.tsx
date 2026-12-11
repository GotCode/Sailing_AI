// Web Google map for the planned route, using the Google Maps JavaScript API.
// Metro picks this file automatically for the web build (".web.tsx"), so react-native-maps
// (native only) is never bundled for web.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DEFAULT_MAP_TYPE, GOOGLE_MAPS_WEB_API_KEY, GOOGLE_MAPS_WEB_MAP_ID } from '../../config/maps';
import { loadGoogleMaps } from '../../services/googleMapsLoader';
import {
  GoogleRouteMapProps,
  LatLng,
  MAP_COLORS,
  buildHazards,
  buildMarkers,
  buildSegments,
  framingPoints,
} from './mapModel';

type GMaps = any; // google.maps namespace (kept untyped to avoid a hard dependency on @types/google.maps)

const toLiteral = (p: LatLng) => ({ lat: p.latitude, lng: p.longitude });

function pinIcon(g: GMaps, color: string, scale = 7) {
  return {
    path: g.SymbolPath.CIRCLE,
    fillColor: color,
    fillOpacity: 1,
    strokeColor: '#FFFFFF',
    strokeWeight: 2,
    scale,
  };
}

export default function GoogleRouteMap({
  waypoints,
  currentWaypointIndex = 0,
  boatPosition,
  stormLocations = [],
  mapType = DEFAULT_MAP_TYPE,
  height = 360,
  onError,
  onWaypointPress,
  heading = 0,
}: GoogleRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const overlaysRef = useRef<any[]>([]);
  const boatMarkerRef = useRef<any>(null);
  // Latest click handler, without re-creating the markers when it changes
  const waypointPressRef = useRef(onWaypointPress);
  waypointPressRef.current = onWaypointPress;
  const infoWindowRef = useRef<any>(null);
  const [gmaps, setGmaps] = useState<GMaps | null>(null);
  const [error, setError] = useState<string | null>(null);

  const markers = useMemo(() => buildMarkers(waypoints, currentWaypointIndex), [waypoints, currentWaypointIndex]);
  const segments = useMemo(() => buildSegments(waypoints), [waypoints]);
  const hazards = useMemo(() => buildHazards(stormLocations), [stormLocations]);

  // 1) Load the SDK once
  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps(GOOGLE_MAPS_WEB_API_KEY)
      .then((g) => !cancelled && setGmaps(g))
      .catch((e: Error) => {
        if (cancelled) return;
        setError(e.message);
        onError?.(e.message);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) Create the map
  useEffect(() => {
    if (!gmaps || !containerRef.current || mapRef.current) return;
    mapRef.current = new gmaps.Map(containerRef.current, {
      center: { lat: 0, lng: 0 },
      zoom: 3,
      mapTypeId: mapType === 'standard' ? 'roadmap' : mapType,
      mapTypeControl: true,
      streetViewControl: false,
      fullscreenControl: true,
      scaleControl: true,
      gestureHandling: 'cooperative',
      ...(GOOGLE_MAPS_WEB_MAP_ID ? { mapId: GOOGLE_MAPS_WEB_MAP_ID } : {}),
    });
    infoWindowRef.current = new gmaps.InfoWindow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmaps]);

  // North Up / Course Up (vector maps only: raster maps stay north up)
  useEffect(() => {
    mapRef.current?.setHeading?.(heading);
  }, [gmaps, heading]);

  // Keep the basemap in sync with the selected map type
  useEffect(() => {
    mapRef.current?.setMapTypeId(mapType === 'standard' ? 'roadmap' : mapType);
  }, [gmaps, mapType]);

  // 3) Draw route, waypoints and hazards whenever they change
  useEffect(() => {
    const g = gmaps;
    const map = mapRef.current;
    if (!g || !map) return;

    overlaysRef.current.forEach((o) => o.setMap(null));
    overlaysRef.current = [];

    segments.forEach((seg) => {
      // Dashed line = transparent stroke + repeated dash symbol
      const line = new g.Polyline({
        map,
        path: seg.path.map(toLiteral),
        geodesic: true,
        strokeOpacity: 0,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: seg.color, scale: 3 },
            offset: '0',
            repeat: seg.mode === 'sail' ? '16px' : '10px',
          },
        ],
      });
      overlaysRef.current.push(line);
    });

    hazards.forEach((hz) => {
      overlaysRef.current.push(
        new g.Circle({
          map,
          center: toLiteral(hz.center),
          radius: hz.radiusMeters,
          strokeColor: hz.strokeColor,
          strokeWeight: 2,
          fillColor: hz.fillColor,
          fillOpacity: 1,
        })
      );
    });

    markers.forEach((m) => {
      const marker = new g.Marker({
        map,
        position: toLiteral(m.position),
        title: m.title,
        icon: pinIcon(g, m.color, m.role === 'start' || m.role === 'end' ? 9 : 7),
        zIndex: m.role === 'current' ? 10 : 1,
      });
      marker.addListener('click', () => {
        waypointPressRef.current?.(m.waypointIndex);
        const doc = (globalThis as any).document; // web-only file; no DOM types in the app's type-check
        const el = doc.createElement('div');
        const strong = doc.createElement('strong');
        strong.textContent = m.title; // textContent: never inject waypoint names as HTML
        el.appendChild(strong);
        if (m.description) {
          const p = doc.createElement('div');
          p.textContent = m.description;
          el.appendChild(p);
        }
        infoWindowRef.current.setContent(el);
        infoWindowRef.current.open({ map, anchor: marker });
      });
      overlaysRef.current.push(marker);
    });

    const pts = framingPoints({ waypoints, stormLocations });
    if (pts.length === 1) {
      map.setCenter(toLiteral(pts[0]));
      map.setZoom(10);
    } else if (pts.length > 1) {
      const bounds = new g.LatLngBounds();
      pts.forEach((p) => bounds.extend(toLiteral(p)));
      map.fitBounds(bounds, 48);
    }
  }, [gmaps, markers, segments, hazards, waypoints, stormLocations]);

  // 4) Move the boat without redrawing everything
  useEffect(() => {
    const g = gmaps;
    const map = mapRef.current;
    if (!g || !map) return;
    if (!boatPosition) {
      boatMarkerRef.current?.setMap(null);
      boatMarkerRef.current = null;
      return;
    }
    if (!boatMarkerRef.current) {
      boatMarkerRef.current = new g.Marker({
        map,
        title: 'Boat position',
        icon: pinIcon(g, MAP_COLORS.boat, 8),
        zIndex: 100,
      });
    }
    boatMarkerRef.current.setPosition(toLiteral(boatPosition));
  }, [gmaps, boatPosition]);

  // Clean up overlays on unmount
  useEffect(
    () => () => {
      overlaysRef.current.forEach((o) => o.setMap(null));
      boatMarkerRef.current?.setMap(null);
    },
    []
  );

  if (error) {
    return (
      <View style={[styles.container, styles.center, { height }]}>
        <Text style={styles.errorText}>Google Maps unavailable: {error}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { height }]}>
      {React.createElement('div', {
        ref: containerRef,
        style: { width: '100%', height: '100%' },
        'aria-label': 'Route map',
      })}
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
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  errorText: {
    color: '#B71C1C',
    textAlign: 'center',
  },
});
