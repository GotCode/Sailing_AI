// Settings → NOAA GRIB (v3.1 #9): download the GRIB with the NOAA GRIB filter
// (gribfilter.php?ds=gfs_0p25), built automatically for the passage: forecast to one day past
// the passage, the variables and levels that matter, and a resolution that fits the size budget.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { ButtonRow, GroupBox } from './InnerTabs';
import NumberStepper from './NumberStepper';
import {
  DEFAULT_NOAA_GRIB_SETTINGS,
  GribDownloadVia,
  loadNoaaGribSettings,
  NoaaGribSettings,
  saveNoaaGribSettings,
} from '../services/noaaGribSettings';
import { estimateGribBytes, formatBytes, GfsResolution, GRIB_VARIABLES, GribVariableId, NOAA_GRIBFILTER_PAGE, RESOLUTION_LABELS } from '@sailing-ai/shared';
import { reportError, reportStatus } from '../services/statusBus';
import { opLog } from '../services/operationLog';

/** Example area for the size estimate: a 600 nm passage plus margins (about 16° × 20°) */
const EXAMPLE_AREA = { south: 50, north: 66, west: -2, east: 18 };

export default function NoaaGribSettingsGroup() {
  const [s, setS] = useState<NoaaGribSettings>(DEFAULT_NOAA_GRIB_SETTINGS);

  useEffect(() => {
    loadNoaaGribSettings().then(setS);
  }, []);

  const save = async (next: Partial<NoaaGribSettings>) => {
    try {
      const v = await saveNoaaGribSettings({ ...s, ...next });
      setS(v);
      opLog('settings', 'NOAA GRIB settings saved', JSON.stringify(v));
    } catch (e) {
      reportError('NOAA GRIB settings', e);
    }
  };

  const toggleVar = (id: GribVariableId) => {
    if (id === 'wind') return; // always needed
    save({ variables: s.variables.includes(id) ? s.variables.filter((v) => v !== id) : [...s.variables, id] });
  };

  const chip = (on: boolean, label: string, onPress: () => void, a11y: string, testID?: string) => (
    <TouchableOpacity key={label} style={[styles.chip, on && styles.chipOn]} onPress={onPress} accessibilityLabel={a11y} accessibilityState={{ selected: on }} testID={testID}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  const exampleHours = (5 + s.extraDays) * 24;
  const sizes = (['0p25', '0p50', '1p00'] as GfsResolution[]).map((r) => `${RESOLUTION_LABELS[r]} ≈ ${formatBytes(estimateGribBytes(EXAMPLE_AREA, r, exampleHours, s.variables))}`);

  return (
    <View>
      <GroupBox title="Download GRIB with the NOAA server">
        <Text style={styles.help}>
          "Download GRIB for route" (Sailing → Plan, Weather Source GRIB) builds a NOAA GRIB filter for the passage, the
          same as {NOAA_GRIBFILTER_PAGE}: the route area plus 200 nm, from now to the end of the passage plus the extra
          day(s), with the variables below.
        </Text>

        <Text style={styles.label}>Download through</Text>
        <ButtonRow>
          {(['server', 'direct'] as GribDownloadVia[]).map((v) =>
            chip(s.via === v, v === 'server' ? 'Sailing AI server' : 'NOAA directly (phone app)', () => save({ via: v }), `Download through ${v}`, `grib-via-${v}`)
          )}
        </ButtonRow>
        <Text style={styles.help}>
          {s.via === 'server'
            ? 'The server fetches it from NOAA: works on the web and the phone; needs a Sailing AI account.'
            : 'The phone app asks NOAA itself: no account needed. Web browsers are blocked by NOAA, so this does not work on the web.'}
        </Text>

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Extra forecast days</Text>
            <Text style={styles.help}>Days past the number of passage days (default 1)</Text>
          </View>
          <NumberStepper value={s.extraDays} onChange={(v) => save({ extraDays: v })} min={0} max={7} unit="day(s)" accessibilityLabel="Extra forecast days" testID="grib-extra-days" />
        </View>

        <Text style={styles.label}>Variables and levels</Text>
        {GRIB_VARIABLES.map((v) => (
          <View key={v.id} style={styles.varRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.varLabel}>
                {v.label} <Text style={styles.code}>({v.vars.join('/')} · {v.levels.map((l) => l.replace(/_/g, ' ')).join(', ')})</Text>
              </Text>
              <Text style={styles.help}>{v.help}</Text>
            </View>
            <Switch
              value={s.variables.includes(v.id)}
              onValueChange={() => toggleVar(v.id)}
              disabled={v.id === 'wind'}
              trackColor={{ false: '#DDD', true: '#0066CC' }}
              accessibilityLabel={`GRIB variable ${v.label}`}
            />
          </View>
        ))}

        <Text style={styles.label}>Resolution</Text>
        <ButtonRow>
          {(['auto', '0p25', '0p50', '1p00'] as NoaaGribSettings['resolution'][]).map((r) =>
            chip(s.resolution === r, r === 'auto' ? 'Auto (fit the size)' : RESOLUTION_LABELS[r as GfsResolution], () => save({ resolution: r }), `Resolution ${r}`)
          )}
        </ButtonRow>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Size budget for Auto</Text>
            <Text style={styles.help}>The finest grid that fits. Up to 3 MB is kept on the device after a restart.</Text>
          </View>
          <NumberStepper value={s.maxMb} onChange={(v) => save({ maxMb: v })} min={1} max={50} unit="MB" accessibilityLabel="GRIB size budget in MB" />
        </View>
        <Text style={styles.help}>For a 5-day, 600 nm passage: {sizes.join(' · ')}</Text>
      </GroupBox>

      <GroupBox title="Server: Fetch new GRIB every 24 hours">
        <View style={styles.row}>
          <Text style={[styles.help, { flex: 1 }]}>
            While a passage is active and watched by the server (Passage → Passage Plan), the server fetches a new NOAA GRIB
            every 24 hours, re-checks the passage with it and tells you (push notification) when the passage plan should be
            updated.
          </Text>
          <Switch
            value={s.serverRefresh}
            onValueChange={(v) => {
              save({ serverRefresh: v });
              reportStatus('info', 'NOAA GRIB', v ? 'The server will fetch a new GRIB every 24 h' : 'No new GRIB from the server');
            }}
            trackColor={{ false: '#DDD', true: '#0066CC' }}
            accessibilityLabel="Server fetches a new GRIB every 24 hours"
          />
        </View>
      </GroupBox>
    </View>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: 11, color: '#777', marginTop: 2, lineHeight: 16 },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginTop: 10, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  varRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#EEE', gap: 8 },
  varLabel: { fontSize: 13, color: '#333', fontWeight: '600' },
  code: { fontSize: 11, color: '#777', fontWeight: '400' },
  chip: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5 },
  chipOn: { backgroundColor: '#0066CC' },
  chipText: { color: '#0066CC', fontWeight: '600', fontSize: 12 },
  chipTextOn: { color: '#FFF' },
});
