// Route Review & Edit → Add / Edit Waypoint (v3.1.4): beside the form, the expected wind
// (direction and speed), heading, true wind angle and recommended sails at the waypoint being
// entered. Inside the current route they come from the route's planned forecast; outside it the
// defaults are shown (see utils/waypointForecast).
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GPSCoordinates, SailingMode, Waypoint } from '../types/sailing';
import { PolarDiagram } from '../types/polar';
import { recommendSailConfiguration } from '../utils/sailingCalculations';
import { describeSails } from '../utils/catamaranView';
import { DEFAULT_TWA, DEFAULT_WIND_KTS, forecastAtPoint, ROUTE_CORRIDOR_NM } from '../utils/waypointForecast';
import { getActivePolar } from '../services/polarCloud';
import SailingRose from './SailingRose';

interface Props {
  /** The current route's waypoints (with their planned forecast) */
  waypoints: Waypoint[];
  latitude: string;
  longitude: string;
  /** The waypoint sailed from (default heading outside the route) */
  previous?: GPSCoordinates | null;
}

export default function WaypointForecastCard({ waypoints, latitude, longitude, previous }: Props) {
  const [polar, setPolar] = useState<PolarDiagram | undefined>(undefined);
  useEffect(() => {
    getActivePolar()
      .then((p) => setPolar(p ?? undefined))
      .catch(() => setPolar(undefined));
  }, []);

  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);
  const valid = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

  const f = useMemo(() => (valid ? forecastAtPoint(waypoints, { latitude: lat, longitude: lon }, previous) : null), [valid, waypoints, lat, lon, previous]);
  const rec = useMemo(
    () => (f ? recommendSailConfiguration(f.windSpeed, Math.abs(f.twa), SailingMode.MIXED, polar) : null),
    [f, polar]
  );

  return (
    <>
    <View style={styles.card} testID="waypoint-forecast">
      <Text style={styles.title}>Expected at this waypoint</Text>
      {!f || !rec ? (
        <Text style={styles.note}>Enter the latitude and longitude to see the wind, heading and recommended sails.</Text>
      ) : (
        <>
          <Text style={[styles.source, f.source === 'default' && styles.sourceDefault]} testID="waypoint-forecast-source">
            {f.source === 'route'
              ? `Route forecast · leg ${f.legFrom} → ${f.legTo}${f.offRouteNm ? ` · ${f.offRouteNm.toFixed(1)} nm off the route` : ''}`
              : `Default: outside the current route${f.offRouteNm !== null ? ` (${f.offRouteNm.toFixed(0)} nm away; more than ${ROUTE_CORRIDOR_NM} nm)` : ''}, so no forecast: ${DEFAULT_WIND_KTS} kt at ${DEFAULT_TWA}° TWA`}
          </Text>
          <Row label="Wind direction" value={`${Math.round(f.windDirection)}°`} />
          <Row label="Wind speed" value={`${f.windSpeed.toFixed(1)} kt`} />
          <Row label="Heading" value={`${Math.round(f.heading)}°`} />
          <Row label="Tide speed" value={f.tide ? `${f.tide.drift.toFixed(1)} kt towards ${Math.round(f.tide.set)}°` : 'no tide data'} />
          <Row label="True wind angle" value={`${Math.abs(Math.round(f.twa))}° ${f.twa < 0 ? 'port' : f.twa > 0 ? 'starboard' : ''}`.trim()} />
          <View style={styles.sails} testID="waypoint-forecast-sails">
            <Text style={styles.sailsLabel}>Recommended sails</Text>
            <Text style={styles.sailsValue}>{describeSails(rec.configuration)}</Text>
            <Text style={styles.small}>
              {rec.description} · about {rec.expectedSpeed.toFixed(1)} kt
            </Text>
            {/* Reefing advice only when it advises a reef (it names the full sails otherwise) */}
            {rec.reefingAdvice && /reef/i.test(rec.reefingAdvice) ? <Text style={styles.small}>{rec.reefingAdvice}</Text> : null}
          </View>
        </>
      )}
    </View>
    {/* Wind rose for the waypoint: full width, under the form and the card */}
    {f && rec ? (
      <View style={styles.rose} testID="waypoint-forecast-rose">
        <SailingRose
          trueWindAngle={Math.abs(f.twa)}
          windDirection={f.windDirection}
          windSpeed={f.windSpeed}
          boatHeading={f.heading}
          boatSpeed={rec.expectedSpeed}
          sailRecommendation={rec}
          current={f.tide}
        />
      </View>
    ) : null}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rose: { flexBasis: '100%', marginTop: 4 },
  card: { flexGrow: 1, flexShrink: 1, flexBasis: 240, maxWidth: 400, backgroundColor: '#F4F8FC', borderRadius: 10, borderWidth: 1, borderColor: '#D6E4F0', padding: 12 },
  title: { fontSize: 15, fontWeight: 'bold', color: '#1F3A5F', marginBottom: 6 },
  source: { fontSize: 12, color: '#2E7D32', marginBottom: 8 },
  sourceDefault: { color: '#E65100' },
  note: { fontSize: 12, color: '#666', fontStyle: 'italic' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, gap: 8 },
  rowLabel: { fontSize: 13, color: '#555' },
  rowValue: { fontSize: 13, fontWeight: '600', color: '#222', flexShrink: 1, textAlign: 'right' },
  sails: { marginTop: 8, padding: 8, backgroundColor: '#E8F5E9', borderRadius: 6 },
  sailsLabel: { fontSize: 12, color: '#2E7D32', fontWeight: '600' },
  sailsValue: { fontSize: 14, fontWeight: 'bold', color: '#1B5E20', marginTop: 2 },
  small: { fontSize: 11, color: '#555', marginTop: 3 },
});
