// Settings → Passage → "Magnetic variation setting" (v3.1.2): 0.0 to 180.0° East or West
// (v3.1.4; was 0.0 to 5.0°), in a scroll edit box (scroll, ▲ ▼ or type the value). Saved as soon as it changes. Used for the compass heading (magnetic → true)
// and for °M bearings in the wind rose.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ButtonRow, GroupBox } from './InnerTabs';
import NumberStepper from './NumberStepper';
import {
  clearMagneticVariation,
  loadMagneticVariation,
  MagneticVariation,
  saveMagneticVariation,
  VARIATION_MAX,
  VARIATION_MIN,
  VARIATION_STEP,
} from '../services/magneticVariation';
import { reportError, reportStatus } from '../services/statusBus';

export default function MagneticVariationGroup() {
  const [v, setV] = useState<MagneticVariation | null>(null);

  useEffect(() => {
    loadMagneticVariation().then(setV);
  }, []);

  const save = async (next: MagneticVariation) => {
    try {
      const value = await saveMagneticVariation(next);
      setV(value);
      reportStatus('success', 'Magnetic variation', `Magnetic variation ${value.degrees.toFixed(1)}°${value.direction} saved`);
    } catch (e) {
      reportError('Magnetic variation', e);
    }
  };

  const clear = async () => {
    try {
      await clearMagneticVariation();
      setV(null);
      reportStatus('info', 'Magnetic variation', 'Magnetic variation not set: bearings are true');
    } catch (e) {
      reportError('Magnetic variation', e);
    }
  };

  const current = v ?? { degrees: 0, direction: 'W' as const };
  return (
    <GroupBox title="Magnetic variation setting">
      <View style={styles.row}>
        <NumberStepper
          value={current.degrees}
          onChange={(degrees) => save({ ...current, degrees })}
          min={VARIATION_MIN}
          max={VARIATION_MAX}
          step={VARIATION_STEP}
          decimals={1}
          unit="°"
          accessibilityLabel="Magnetic variation in degrees"
          testID="magnetic-variation"
        />
        <ButtonRow>
          {(['E', 'W'] as const).map((d) => (
            <TouchableOpacity
              key={d}
              style={[styles.dir, current.direction === d && styles.dirOn]}
              onPress={() => save({ ...current, direction: d })}
              accessibilityLabel={d === 'E' ? 'Variation East' : 'Variation West'}
              accessibilityState={{ selected: current.direction === d }}
              testID={`magnetic-variation-${d}`}
            >
              <Text style={[styles.dirText, current.direction === d && styles.dirTextOn]}>{d === 'E' ? 'East' : 'West'}</Text>
            </TouchableOpacity>
          ))}
        </ButtonRow>
      </View>
      <Text style={styles.status} testID="magnetic-variation-status">
        {v ? `Set: ${v.degrees.toFixed(1)}°${v.direction}. Compass headings are corrected to true; the wind rose can show °M.` : 'Not set: bearings are true (°T) and the device compass is not corrected.'}
      </Text>
      {v ? (
        <TouchableOpacity onPress={clear} accessibilityLabel="Clear the magnetic variation">
          <Text style={styles.link}>Clear (use true bearings only)</Text>
        </TouchableOpacity>
      ) : null}
      {v && v.degrees > 30 ? (
        <Text style={styles.warn} testID="magnetic-variation-large">
          ⚠ {v.degrees.toFixed(1)}° is a very large variation (found only near the magnetic poles): check it against the chart, as it turns every compass heading.
        </Text>
      ) : null}
      <Text style={styles.note}>
        Range 0.0–180.0°. Read the variation for your sailing area from the chart's compass rose (and its yearly change). East: true = magnetic + variation. West: true = magnetic − variation.
      </Text>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  dir: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  dirOn: { backgroundColor: '#0066CC' },
  dirText: { color: '#0066CC', fontWeight: '600' },
  dirTextOn: { color: '#FFF' },
  status: { fontSize: 12, color: '#333', marginTop: 8 },
  link: { fontSize: 12, color: '#0066CC', textDecorationLine: 'underline', marginTop: 4 },
  warn: { fontSize: 12, color: '#E65100', fontWeight: '600', marginTop: 6 },
  note: { fontSize: 11, color: '#777', marginTop: 6, fontStyle: 'italic' },
});
