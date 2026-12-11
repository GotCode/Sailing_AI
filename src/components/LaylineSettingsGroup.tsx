// Settings → Passage → "Wind Rose Laylines" (v3.1.4), as on B&G SailSteer: where the target TWA
// comes from (polar or manual angles), the wind history window for the wind shift sectors, and
// tide correction. Saved as soon as it is changed.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ButtonRow, GroupBox } from './InnerTabs';
import {
  DEFAULT_LAYLINE_SETTINGS,
  HISTORY_MINUTE_OPTIONS,
  LaylineSettings,
  loadLaylineSettings,
  saveLaylineSettings,
} from '../services/windRoseSettings';
import { reportError, reportStatus } from '../services/statusBus';

export default function LaylineSettingsGroup() {
  const [s, setS] = useState<LaylineSettings>(DEFAULT_LAYLINE_SETTINGS);
  const [up, setUp] = useState(String(DEFAULT_LAYLINE_SETTINGS.manualUpwind));
  const [down, setDown] = useState(String(DEFAULT_LAYLINE_SETTINGS.manualDownwind));

  useEffect(() => {
    loadLaylineSettings().then((v) => {
      setS(v);
      setUp(String(v.manualUpwind));
      setDown(String(v.manualDownwind));
    });
  }, []);

  const save = async (change: Partial<LaylineSettings>, what: string) => {
    try {
      const v = await saveLaylineSettings(change);
      setS(v);
      setUp(String(v.manualUpwind));
      setDown(String(v.manualDownwind));
      reportStatus('success', 'Wind rose', `Laylines: ${what}`);
    } catch (e) {
      reportError('Wind rose', e);
    }
  };

  const option = (on: boolean, label: string, onPress: () => void, testID: string) => (
    <TouchableOpacity
      key={testID}
      style={[styles.option, on && styles.optionOn]}
      onPress={onPress}
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      testID={testID}
    >
      <Text style={[styles.optionText, on && styles.optionTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <GroupBox title="Wind Rose Laylines">
      <Text style={styles.label}>Target wind angle (TWA)</Text>
      <ButtonRow>
        {option(s.targetSource === 'polar', 'Polar (default)', () => save({ targetSource: 'polar' }, 'target TWA from the polar'), 'layline-target-polar')}
        {option(s.targetSource === 'manual', 'Manual', () => save({ targetSource: 'manual' }, 'manual target TWA'), 'layline-target-manual')}
      </ButtonRow>
      {s.targetSource === 'manual' ? (
        <View style={styles.row}>
          <Text style={styles.small}>Upwind °</Text>
          <TextInput
            style={styles.input}
            value={up}
            onChangeText={(t) => setUp(t.replace(/[^0-9]/g, ''))}
            onBlur={() => save({ manualUpwind: Number(up) }, `upwind ${up}°`)}
            keyboardType="numeric"
            accessibilityLabel="Manual upwind target TWA, 25 to 80 degrees"
            testID="layline-manual-upwind"
          />
          <Text style={styles.small}>Downwind °</Text>
          <TextInput
            style={styles.input}
            value={down}
            onChangeText={(t) => setDown(t.replace(/[^0-9]/g, ''))}
            onBlur={() => save({ manualDownwind: Number(down) }, `downwind ${down}°`)}
            keyboardType="numeric"
            accessibilityLabel="Manual downwind target TWA, 100 to 180 degrees"
            testID="layline-manual-downwind"
          />
        </View>
      ) : null}

      <Text style={styles.label}>Wind history (wind shift sectors)</Text>
      <ButtonRow>
        {HISTORY_MINUTE_OPTIONS.map((m) =>
          option(s.historyMinutes === m, `${m} min`, () => save({ historyMinutes: m }, `wind history ${m} min`), `layline-history-${m}`)
        )}
      </ButtonRow>

      <View style={[styles.row, { marginTop: 8 }]}>
        <Text style={styles.label}>Tide correction</Text>
        <Switch
          value={s.tideCorrection}
          onValueChange={(v) => save({ tideCorrection: v }, `tide correction ${v ? 'on' : 'off'}`)}
          accessibilityLabel="Tide correction for the laylines"
          testID="layline-tide-correction"
        />
      </View>
      <Text style={styles.note}>
        The dashed laylines are the courses to steer now at the target TWA on each tack (green starboard, red port). The shaded
        sectors around them run from the layline at the biggest recent header to the biggest recent lift within the wind history.
        With tide correction the laylines are tracks over the ground, using the forecast tide or the live COG/SOG against heading
        and boat speed.
      </Text>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: '#333', marginTop: 6, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  small: { fontSize: 12, color: '#555' },
  input: { borderWidth: 1, borderColor: '#CCC', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, width: 60, fontSize: 14, backgroundColor: '#FFF' },
  option: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  optionOn: { backgroundColor: '#0066CC' },
  optionText: { color: '#0066CC', fontWeight: '600' },
  optionTextOn: { color: '#FFF' },
  note: { fontSize: 11, color: '#777', marginTop: 6, fontStyle: 'italic' },
});
