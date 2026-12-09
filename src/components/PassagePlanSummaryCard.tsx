// Passage plan summary: departure, ETA, time buffer, weather sources and notes (G-20, G-22, G-24).
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PassagePlanSummary } from '../types/sailing';
import { formatUtc } from '../utils/sun';
import { WEATHER_SOURCE_LABELS, WeatherSourceId } from '../services/weatherSource';

interface Props {
  plan: PassagePlanSummary;
}

const sourceLabel = (s: string) => WEATHER_SOURCE_LABELS[s as WeatherSourceId] ?? s;

export default function PassagePlanSummaryCard({ plan }: Props) {
  const d = (x: Date | string) => formatUtc(new Date(x));
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Passage Plan</Text>
      {plan.forecastLabel ? <Row label="Forecast" value={plan.forecastLabel} /> : null}
      <Row label="Depart" value={d(plan.departure)} />
      <Row label="ETA" value={`${d(plan.eta)} (${plan.passageHours.toFixed(1)} h)`} />
      <Row label={`With ${plan.bufferPct}% buffer`} value={`${d(plan.latestArrival)} (${plan.bufferedHours.toFixed(1)} h)`} />
      {plan.arriveBy ? <Row label="Arrive by" value={d(plan.arriveBy)} /> : null}
      {plan.distanceNm !== undefined ? <Row label="Distance" value={`${plan.distanceNm.toFixed(1)} nm`} /> : null}
      {plan.averageSpeedKts !== undefined ? <Row label="Average speed" value={`${plan.averageSpeedKts.toFixed(1)} kts`} /> : null}
      <Row
        label="Arrival in daylight"
        value={plan.arrivalInDaylight === undefined ? '—' : plan.arrivalInDaylight ? 'Yes' : 'NO: adjust departure or add a stopover'}
        warn={plan.arrivalInDaylight === false}
      />
      <Row
        label="Weather"
        value={plan.weatherSources.length > 0 ? plan.weatherSources.map(sourceLabel).join(', ') : 'none'}
        warn={plan.weatherSources.length === 0 || !!plan.staleWeather}
      />
      {plan.planBPorts.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.label}>Plan B ports</Text>
          {plan.planBPorts.map((p) => (
            <Text key={p.name} style={styles.small}>
              • {p.name}
              {p.note ? ` (${p.note})` : ''}
            </Text>
          ))}
        </View>
      ) : (
        <Text style={[styles.small, styles.warnText]}>No Plan B ports set</Text>
      )}
      {plan.notes.map((n, i) => (
        <Text key={i} style={[styles.small, styles.note]}>
          ⚠️ {n}
        </Text>
      ))}
      <Text style={styles.advisory}>
        If squalls or thunderstorms are likely on the route, delay or re-route. Times are UTC.
      </Text>
    </View>
  );
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, warn && styles.warnText]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#F1F8FF', borderRadius: 8, padding: 12, marginTop: 12, borderWidth: 1, borderColor: '#BBDEFB' },
  title: { fontSize: 15, fontWeight: 'bold', color: '#0D47A1', marginBottom: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2, gap: 8 },
  block: { marginTop: 6 },
  label: { fontSize: 13, color: '#555', fontWeight: '600' },
  value: { fontSize: 13, color: '#222', flexShrink: 1, textAlign: 'right' },
  small: { fontSize: 12, color: '#444', marginTop: 2 },
  note: { color: '#E65100' },
  warnText: { color: '#D32F2F' },
  advisory: { fontSize: 11, color: '#666', marginTop: 8, fontStyle: 'italic' },
});
