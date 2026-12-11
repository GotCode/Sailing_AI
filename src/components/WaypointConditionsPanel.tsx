// Sailing → Route Map (v3.1.2): the planned conditions at the selected waypoint and the wind
// rose for the boat sailing the passage there. Select a waypoint on the map, or step through
// them with ◀ ▶. v3.1.4: `part` draws the rose (Route Map, left) or the details (right, above
// the map) on their own.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Waypoint } from '../types/sailing';
import SailingRose from './SailingRose';
import { waypointConditions } from '../utils/waypointConditions';
import { formatUtc } from '../utils/sun';

interface Props {
  waypoints: Waypoint[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  /** 'rose': the wind rose only; 'details': the conditions only; 'all' (default): both */
  part?: 'all' | 'rose' | 'details';
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

export default function WaypointConditionsPanel({ waypoints, selectedIndex, onSelect, part = 'all' }: Props) {
  const c = waypointConditions(waypoints, selectedIndex);
  if (!c) return null;
  const hasWind = c.windSpeed !== undefined && c.trueWindAngle !== undefined;
  const canPrev = c.index > 0;
  const canNext = c.index < waypoints.length - 1;

  const rose = hasWind ? (
    <SailingRose
      trueWindAngle={c.trueWindAngle!}
      windSpeed={c.windSpeed!}
      boatHeading={c.heading}
      windDirection={c.windDirection}
      boatSpeed={c.speedKts}
      // The plan's leg: course and speed over ground
      cog={c.heading}
      sog={c.speedKts}
      bearingToWaypoint={c.bearingToNext}
      distanceToWaypoint={c.distanceToNext}
      waypointName={c.legTo}
      current={c.current}
      windHistory={c.windHistory}
      waveHeight={c.waveHeight}
    />
  ) : null;
  if (part === 'rose') {
    return rose ? <View testID="waypoint-conditions-rose">{rose}</View> : null;
  }

  return (
    <View style={styles.panel} testID="waypoint-conditions">
      <Text style={styles.title}>Conditions</Text>
      <View style={styles.picker}>
        <TouchableOpacity
          style={[styles.step, !canPrev && styles.stepOff]}
          onPress={() => canPrev && onSelect(c.index - 1)}
          disabled={!canPrev}
          accessibilityLabel="Previous waypoint"
        >
          <Text style={styles.stepText}>◀</Text>
        </TouchableOpacity>
        <Text style={styles.wpName} testID="waypoint-conditions-name" numberOfLines={1}>
          {c.index + 1}. {c.name}
        </Text>
        <TouchableOpacity
          style={[styles.step, !canNext && styles.stepOff]}
          onPress={() => canNext && onSelect(c.index + 1)}
          disabled={!canNext}
          accessibilityLabel="Next waypoint"
        >
          <Text style={styles.stepText}>▶</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.hint}>Click a waypoint on the map to see its planned conditions.</Text>

      {c.eta ? <Row label="Planned time" value={formatUtc(c.eta)} /> : null}
      {hasWind ? (
        <>
          <Row label="Wind" value={`${c.windSpeed!.toFixed(0)} kts from ${c.windDirection}°`} />
          {c.gustSpeed !== undefined ? <Row label="Gusts" value={`${c.gustSpeed.toFixed(0)} kts`} /> : null}
          {c.waveHeight !== undefined ? <Row label="Waves" value={`${c.waveHeight.toFixed(1)} m`} /> : null}
          <Row label="Tide speed" value={c.current ? `${c.current.drift.toFixed(1)} kts towards ${Math.round(c.current.set)}°` : 'no tide data'} />
        </>
      ) : (
        <Text style={styles.noWind}>No forecast in the plan for this waypoint: fetch the weather and use Auto Create Passage Route.</Text>
      )}
      <Row label={c.arriving ? 'Arriving on course' : `Course to ${c.legTo ?? 'next'}`} value={`${c.heading}°`} />
      {hasWind ? <Row label="True wind angle" value={`${c.trueWindAngle}° ${c.tack}`} /> : null}
      {c.useEngine ? <Row label="Propulsion" value="Engine" /> : c.sails ? <Row label="Sails" value={c.sails} /> : null}
      {c.speedKts !== undefined ? <Row label="Planned speed" value={`${c.speedKts.toFixed(1)} kts`} /> : null}
      {c.routingTactic && c.routingTactic !== 'direct' ? (
        <Text style={styles.routing} testID="waypoint-conditions-routing">
          {c.routingNote ?? (c.routingTactic === 'tack' ? 'The plan tacks on this leg' : 'The plan gybes on this leg')}
        </Text>
      ) : null}

      {part === 'all' ? rose : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#FFF', borderRadius: 8, borderWidth: 1, borderColor: '#DDE6EF', padding: 10 },
  title: { fontSize: 16, fontWeight: '700', color: '#1F3A5F', marginBottom: 6 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  step: { width: 30, height: 30, borderRadius: 6, backgroundColor: '#0066CC', alignItems: 'center', justifyContent: 'center' },
  stepOff: { opacity: 0.3 },
  stepText: { color: '#FFF', fontSize: 13 },
  wpName: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '700', color: '#333' },
  hint: { fontSize: 11, color: '#777', marginTop: 4, marginBottom: 6, textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: '#F0F3F6', gap: 8 },
  label: { fontSize: 12, color: '#555' },
  value: { fontSize: 12, fontWeight: '600', color: '#222', flexShrink: 1, textAlign: 'right' },
  routing: { fontSize: 12, color: '#1F3A5F', fontStyle: 'italic', marginTop: 6 },
  noWind: { fontSize: 12, color: '#E65100', marginVertical: 6 },
});
