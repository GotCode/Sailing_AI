// Sailing tab: passage planning inputs: arrive-by time and time buffer (G-24), Plan B ports
// (G-25), offline weather from a GRIB file (G-21) or a NOAA GFS download (G-27), and the
// Copenhagen → Oslo example (onboarding).
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { GribSummary } from '../services/gribStore';

interface Props {
  arriveBy: string;
  onArriveByChange: (v: string) => void;
  bufferPct: string;
  onBufferPctChange: (v: string) => void;
  planBText: string;
  onPlanBTextChange: (v: string) => void;
  grib: GribSummary | null;
  gribBusy: boolean;
  onImportGrib: () => void;
  onDownloadGrib: () => void;
  onClearGrib: () => void;
  onLoadExample: () => void;
}

function gribStatus(g: GribSummary): string {
  const last = new Date(g.lastTime);
  const expired = last.getTime() < Date.now();
  const parts = [
    `${g.name}`,
    `${g.steps} steps to ${last.toISOString().slice(0, 16).replace('T', ' ')} UTC${expired ? ' (OUT OF DATE)' : ''}`,
    `${g.bounds.south.toFixed(0)}–${g.bounds.north.toFixed(0)}°N, ${g.bounds.west.toFixed(0)}–${g.bounds.east.toFixed(0)}°E`,
    g.hasWaves ? 'wind + waves' : 'wind only',
  ];
  if (!g.persisted) parts.push('not kept after restart (file too large)');
  return parts.join(' · ');
}

export default function PassagePlanPanel(props: Props) {
  const { grib } = props;
  return (
    <View style={styles.wrap}>
      <TouchableOpacity style={styles.example} onPress={props.onLoadExample} accessibilityLabel="Load the Copenhagen to Oslo example">
        <Text style={styles.exampleText}>📘 Load example: Copenhagen → Oslo</Text>
      </TouchableOpacity>

      <Text style={styles.label}>Arrive by (UTC, optional)</Text>
      <TextInput
        style={styles.input}
        value={props.arriveBy}
        onChangeText={props.onArriveByChange}
        placeholder="YYYY-MM-DD HH:MM — leave empty to plan from the start date"
        placeholderTextColor="#999"
        autoCapitalize="none"
      />
      <Text style={styles.help}>The departure time is worked out from your polar, the forecast and the time buffer.</Text>

      <View style={styles.inline}>
        <Text style={styles.label}>Time buffer (%)</Text>
        <TextInput
          style={[styles.input, styles.small]}
          value={props.bufferPct}
          onChangeText={props.onBufferPctChange}
          keyboardType="numeric"
          placeholder="20"
          placeholderTextColor="#999"
        />
      </View>

      <Text style={styles.label}>Plan B ports (one per line: Name; position; note)</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={props.planBText}
        onChangeText={props.onPlanBTextChange}
        multiline
        placeholder={"Helsingør; 56.0389, 12.6136\nGothenburg; 57°40.2'N 11°51.0'E; fuel"}
        placeholderTextColor="#999"
        autoCapitalize="none"
      />

      <Text style={styles.label}>Offline weather (GRIB)</Text>
      <Text style={[styles.help, grib && new Date(grib.lastTime).getTime() < Date.now() && styles.warn]}>
        {grib
          ? gribStatus(grib)
          : 'None loaded. Forecasts come from Windy (with your key) or Open-Meteo (no key needed) while online.'}
      </Text>
      <View style={styles.row}>
        <TouchableOpacity style={styles.button} onPress={props.onImportGrib} disabled={props.gribBusy} accessibilityLabel="Import a GRIB file">
          <Text style={styles.buttonText}>Import GRIB file</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.button}
          onPress={props.onDownloadGrib}
          disabled={props.gribBusy}
          accessibilityLabel="Download NOAA GFS GRIB for the route"
        >
          <Text style={styles.buttonText}>Download GRIB for route</Text>
        </TouchableOpacity>
        {grib ? (
          <TouchableOpacity style={styles.secondary} onPress={props.onClearGrib} disabled={props.gribBusy} accessibilityLabel="Remove the GRIB file">
            <Text style={styles.secondaryText}>Remove</Text>
          </TouchableOpacity>
        ) : null}
        {props.gribBusy ? <ActivityIndicator size="small" color="#0066CC" /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  example: { backgroundColor: '#E8F5E9', borderRadius: 6, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: '#A5D6A7' },
  exampleText: { color: '#1B5E20', fontWeight: '600', textAlign: 'center' },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginTop: 10, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#CCC', borderRadius: 6, padding: 8, fontSize: 14, color: '#333', backgroundColor: '#FFF' },
  multiline: { minHeight: 70, textAlignVertical: 'top' },
  small: { width: 80, marginLeft: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  help: { fontSize: 12, color: '#666', marginTop: 3 },
  warn: { color: '#D32F2F' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, alignItems: 'center' },
  button: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  buttonText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderColor: '#D32F2F', borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#D32F2F', fontWeight: '600' },
});
