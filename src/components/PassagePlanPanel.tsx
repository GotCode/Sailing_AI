// Sailing tab: Plan B ports (G-25), "Weather Source:" Online or GRIB (v3.1 #3) and offline
// weather from a GRIB file (G-21) or a NOAA GFS download (G-27, v3.1 #9). The arrive-by time sits next to the departure (v3.0 #8), the buffer time is
// in Settings → Passage settings (v3.0 #5) and the example loads from the top bar (v3.0 #3).
// A failed GRIB download is explained in full here (v3.0 #7).
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { GribSummary } from '../services/gribStore';
import { GribFailureExplanation } from '../utils/gribDownloadErrors';
import { WeatherMode, WEATHER_MODE_LABELS } from '../services/weatherMode';
import { manualGribFilterSteps, NOAA_GRIBFILTER_PAGE } from '../utils/noaaGribFilter';
import type { GribArea } from '../services/gfsGribDownload';

interface Props {
  planBText: string;
  onPlanBTextChange: (v: string) => void;
  grib: GribSummary | null;
  gribBusy: boolean;
  onImportGrib: () => void;
  onDownloadGrib: () => void;
  onClearGrib: () => void;
  /** Explanation of the last failed GRIB download, shown until dismissed */
  gribError?: GribFailureExplanation | null;
  onDismissGribError?: () => void;
  /** "Weather Source:" GRIB or Online (v3.1 #3) */
  weatherMode: WeatherMode;
  onWeatherModeChange: (m: WeatherMode) => void;
  /** Route area and forecast hours, to fill in the manual NOAA download steps */
  gribArea?: GribArea;
  gribHours: number;
  /** What "Download GRIB for route" will fetch (from Settings → NOAA GRIB) */
  downloadDescription?: string;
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
  const [showManual, setShowManual] = useState(false);
  return (
    <View style={styles.wrap}>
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

      <View style={styles.sourceRow}>
        <Text style={styles.sourceLabel}>Weather Source:</Text>
        {(['online', 'grib'] as WeatherMode[]).map((m) => {
          const on = props.weatherMode === m;
          return (
            <TouchableOpacity
              key={m}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => props.onWeatherModeChange(m)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Weather Source ${WEATHER_MODE_LABELS[m]}`}
              testID={`weather-source-${m}`}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{WEATHER_MODE_LABELS[m]}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {props.weatherMode === 'online' ? (
        <Text style={styles.help} testID="weather-source-online-help">
          Forecasts from Windy (with your key in Settings) or Open-Meteo (no key needed). A GRIB on the device is used only
          when there is no connection{grib ? ` (loaded: ${grib.name})` : ''}.
        </Text>
      ) : (
        <View testID="grib-commands">
          <Text style={styles.label}>Offline weather (GRIB)</Text>
          <Text style={[styles.help, grib && new Date(grib.lastTime).getTime() < Date.now() && styles.warn]}>
            {grib ? gribStatus(grib) : 'No GRIB loaded: import a GRIB file or download one for the route while you have internet.'}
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
          {props.downloadDescription ? <Text style={styles.help}>{props.downloadDescription}</Text> : null}
          <TouchableOpacity onPress={() => setShowManual(!showManual)} accessibilityLabel="Show how to download the GRIB by hand from NOAA">
            <Text style={styles.link}>{showManual ? '▾' : '▸'} Download by hand from the NOAA GRIB filter</Text>
          </TouchableOpacity>
          {showManual ? (
            <View style={styles.manualBox} testID="grib-manual-steps">
              {manualGribFilterSteps(props.gribArea, props.gribHours).map((t, i) => (
                <Text key={i} style={styles.manualText} selectable>
                  {i + 1}. {t}
                </Text>
              ))}
              <Text style={styles.manualUrl} selectable>
                {NOAA_GRIBFILTER_PAGE}
              </Text>
            </View>
          ) : null}
        </View>
      )}
      {props.gribError ? (
        <View style={styles.errorBox} accessibilityRole="alert" testID="grib-error">
          <View style={styles.errorHeader}>
            <Text style={styles.errorTitle}>⛔ {props.gribError.title}</Text>
            {props.onDismissGribError ? (
              <TouchableOpacity onPress={props.onDismissGribError} accessibilityLabel="Dismiss the GRIB error">
                <Text style={styles.errorClose}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <Text style={styles.errorText}>{props.gribError.what}</Text>
          <Text style={styles.errorSub}>Why</Text>
          <Text style={styles.errorText}>{props.gribError.why}</Text>
          <Text style={styles.errorSub}>What to do</Text>
          {props.gribError.fix.map((f) => (
            <Text key={f} style={styles.errorText} selectable>
              • {f}
            </Text>
          ))}
          {props.gribError.technical.length > 0 ? (
            <>
              <Text style={styles.errorSub}>Details</Text>
              {props.gribError.technical.map((t) => (
                <Text key={t} style={styles.errorTech} selectable>
                  {t}
                </Text>
              ))}
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginTop: 10, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#CCC', borderRadius: 6, padding: 8, fontSize: 14, color: '#333', backgroundColor: '#FFF' },
  multiline: { minHeight: 70, textAlignVertical: 'top' },
  help: { fontSize: 12, color: '#666', marginTop: 3 },
  warn: { color: '#D32F2F' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, alignItems: 'center' },
  button: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  buttonText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderColor: '#D32F2F', borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#D32F2F', fontWeight: '600' },
  sourceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  sourceLabel: { fontSize: 14, fontWeight: '600', color: '#333', marginRight: 4 },
  chip: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 5 },
  chipOn: { backgroundColor: '#0066CC' },
  chipText: { color: '#0066CC', fontWeight: '600' },
  chipTextOn: { color: '#FFF' },
  link: { fontSize: 13, color: '#0066CC', fontWeight: '600', marginTop: 8 },
  manualBox: { marginTop: 6, backgroundColor: '#F3F7FB', borderRadius: 6, padding: 10 },
  manualText: { fontSize: 12, color: '#333', lineHeight: 18 },
  manualUrl: { fontSize: 12, color: '#0066CC', marginTop: 4 },
  errorBox: { marginTop: 10, backgroundColor: '#FFEBEE', borderColor: '#EF9A9A', borderWidth: 1, borderRadius: 6, padding: 10 },
  errorHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  errorTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: '#B71C1C' },
  errorClose: { fontSize: 16, color: '#B71C1C', paddingHorizontal: 6 },
  errorSub: { fontSize: 12, fontWeight: '700', color: '#7F1D1D', marginTop: 6 },
  errorText: { fontSize: 12, color: '#333', marginTop: 2, lineHeight: 17 },
  errorTech: { fontSize: 11, color: '#555', fontFamily: 'monospace' },
});
