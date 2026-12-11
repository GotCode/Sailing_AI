// Sailing conditions and wind rose (v3.1.4): moved from the Sailing tab's "Conditions" view into
// Route → Route Review & Edit. Enter the wind speed and true wind angle to see the recommended
// sails and the wind rose. While Realtime GPS Tracking or the simulation runs (Sailing tab), the
// rose follows the boat: its heading, COG, the simulated wind, and the next waypoint of this route.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import SailingRose from './SailingRose';
import SailConfigDisplay from './SailConfigDisplay';
import { Route, SailingMode } from '../types/sailing';
import { PolarDiagram } from '../types/polar';
import { calculateBearing, calculateDistance, recommendSailConfiguration } from '../utils/sailingCalculations';
import { firstLeg, nearestLeg, waypointPosition } from '../utils/waypointForecast';
import { KnownPosition, latestPosition, subscribePosition } from '../services/positionBus';
import { getActivePolar } from '../services/polarCloud';

/** The tide at a waypoint (0 kn is slack water, not missing) */
const tideAt = (w: { currentSpeed?: number; currentDirection?: number }) =>
  w.currentSpeed !== undefined ? { set: w.currentDirection ?? 0, drift: w.currentSpeed } : undefined;

/** A position older than this is not shown as live */
export const LIVE_MAX_AGE_MS = 60 * 1000;

const numeric = (t: string) => t.replace(/[^0-9.]/g, '');

export default function SailingConditionsPanel({ route }: { route: Route | null }) {
  const [open, setOpen] = useState(true);
  const [windSpeed, setWindSpeed] = useState('10');
  const [trueWindAngle, setTrueWindAngle] = useState('90');
  const [polar, setPolar] = useState<PolarDiagram | undefined>(undefined);
  const [live, setLive] = useState<KnownPosition | null>(() => latestPosition(new Date(), LIVE_MAX_AGE_MS));

  useEffect(() => {
    getActivePolar()
      .then((p) => setPolar(p ?? undefined))
      .catch(() => setPolar(undefined)); // factory Lagoon 440 polar
  }, []);
  useEffect(() => subscribePosition(setLive), []);
  // A position that stops updating is no longer live
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => setLive(latestPosition(new Date(), LIVE_MAX_AGE_MS)), LIVE_MAX_AGE_MS);
    return () => clearTimeout(t);
  }, [live]);

  const tws = live?.wind?.speedKts ?? (parseFloat(windSpeed) || 10);
  const twa = parseFloat(trueWindAngle) || 90;
  // Without a live heading the boat sails the route's first leg (it pointed north, 000°, before:
  // the reverse of a southbound route)
  const planLeg = useMemo(() => firstLeg(route?.waypoints), [route]);
  const heading = live?.headingDeg ?? planLeg?.course ?? 0;
  const angle = live?.wind ? Math.abs((((live.wind.directionDeg - heading) % 360) + 540) % 360 - 180) : twa;
  // The entered wind angle is taken on starboard: the wind comes from heading + TWA
  const windDirection = live?.wind?.directionDeg ?? (((heading + twa) % 360) + 360) % 360;

  const recommendation = useMemo(
    () => recommendSailConfiguration(tws, Math.min(180, Math.max(0, angle)), SailingMode.MIXED, polar, { waveHeight: live?.waveHeight ?? 0 }),
    [tws, angle, polar, live?.waveHeight]
  );

  // The next waypoint of this route from the live position
  const next = useMemo(() => {
    if (!live) {
      // Planning: the first leg's waypoint
      const w = route?.waypoints?.[1];
      return planLeg && w ? { name: planLeg.to, bearing: planLeg.course, distance: planLeg.distance, current: tideAt(w) } : null;
    }
    if (!route?.waypoints?.length) return null;
    const leg = nearestLeg(route.waypoints, live.position);
    const w = leg ? route.waypoints[leg.index + 1] : route.waypoints[0];
    const p = waypointPosition(w);
    return { name: w.name, bearing: calculateBearing(live.position, p), distance: calculateDistance(live.position, p), current: tideAt(w) };
  }, [live, route, planLeg]);

  return (
    <View style={styles.section} testID="sailing-conditions">
      <TouchableOpacity onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={open ? 'Hide sailing conditions and wind rose' : 'Show sailing conditions and wind rose'} testID="sailing-conditions-toggle">
        <Text style={styles.title}>💨 Sailing Conditions & Wind Rose {open ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {open ? (
      <>
      {live ? (
        <Text style={styles.live} testID="sailing-conditions-live">
          Live: {live.source === 'simulation' ? 'route simulation' : 'Realtime GPS Tracking'} (Sailing tab)
        </Text>
      ) : planLeg ? (
        <Text style={styles.course} testID="sailing-conditions-course">
          Heading {planLeg.course}°: the route's course {planLeg.from} → {planLeg.to}
        </Text>
      ) : null}
      <View style={styles.row}>
        <View style={styles.group}>
          <Text style={styles.label}>Wind Speed (kts)</Text>
          <TextInput
            style={[styles.input, live?.wind && styles.inputOff]}
            value={live?.wind ? live.wind.speedKts.toFixed(1) : windSpeed}
            editable={!live?.wind}
            onChangeText={(t) => setWindSpeed(numeric(t))}
            keyboardType="numeric"
            accessibilityLabel="Wind speed in knots"
          />
        </View>
        <View style={styles.group}>
          <Text style={styles.label}>True Wind Angle (°)</Text>
          <TextInput
            style={[styles.input, live?.wind && styles.inputOff]}
            value={live?.wind ? Math.round(angle).toString() : trueWindAngle}
            editable={!live?.wind}
            onChangeText={(t) => setTrueWindAngle(numeric(t))}
            keyboardType="numeric"
            accessibilityLabel="True wind angle in degrees"
          />
        </View>
      </View>

      <View style={styles.recommendation} testID="sailing-conditions-recommendation">
        <Text style={styles.recommendationTitle}>Recommended Sail Configuration:</Text>
        <SailConfigDisplay
          configuration={recommendation.configuration}
          expectedSpeed={recommendation.expectedSpeed}
          description={recommendation.description}
          reefingAdvice={recommendation.reefingAdvice}
        />
      </View>

      <SailingRose
        trueWindAngle={twa}
        windDirection={windDirection}
        windSpeed={tws}
        boatHeading={heading}
        cog={live?.cogDeg ?? undefined}
        sog={live?.sogKts ?? undefined}
        boatSpeed={recommendation.expectedSpeed}
        bearingToWaypoint={next?.bearing}
        distanceToWaypoint={next?.distance}
        waypointName={next?.name}
        current={next?.current}
        sailRecommendation={recommendation}
        waveHeight={live?.waveHeight ?? undefined}
        isSimulation={live?.source === 'simulation'}
      />
      </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: '#FFFFFF', margin: 10, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#E0E0E0' },
  title: { fontSize: 17, fontWeight: 'bold', color: '#1F3A5F', marginBottom: 8 },
  course: { fontSize: 12, color: '#1F3A5F', fontWeight: '600', marginBottom: 6 },
  live: { fontSize: 12, color: '#2E7D32', fontWeight: '600', marginBottom: 6 },
  row: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  group: { flex: 1, minWidth: 140 },
  label: { fontSize: 13, color: '#555', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#CCC', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, backgroundColor: '#FFF' },
  inputOff: { backgroundColor: '#F0F0F0', color: '#666' },
  recommendation: { marginTop: 12, marginBottom: 8, padding: 10, backgroundColor: '#E8F5E9', borderRadius: 8 },
  recommendationTitle: { fontSize: 14, fontWeight: '600', color: '#2E7D32', marginBottom: 6 },
});
