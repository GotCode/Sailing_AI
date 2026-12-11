// Settings → Passage → "Wind Rose Boat Shape" (v3.1.2): Monohull (default) or Catamaran, the
// boat drawn at the centre of the wind rose. Saved as soon as it is chosen.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { ButtonRow, GroupBox } from './InnerTabs';
import { BOAT_SHAPE_LABELS, BoatShape, DEFAULT_BOAT_SHAPE, loadBoatShape, saveBoatShape } from '../services/windRoseSettings';
import { reportError, reportStatus } from '../services/statusBus';

export default function BoatShapeGroup() {
  const [shape, setShape] = useState<BoatShape>(DEFAULT_BOAT_SHAPE);

  useEffect(() => {
    loadBoatShape().then(setShape);
  }, []);

  const choose = async (next: BoatShape) => {
    try {
      setShape(await saveBoatShape(next));
      reportStatus('success', 'Wind rose', `Wind rose boat shape: ${BOAT_SHAPE_LABELS[next]}`);
    } catch (e) {
      reportError('Wind rose', e);
    }
  };

  return (
    <GroupBox title="Wind Rose Boat Shape">
      <ButtonRow>
        {(Object.keys(BOAT_SHAPE_LABELS) as BoatShape[]).map((s) => (
          <TouchableOpacity
            key={s}
            style={[styles.option, shape === s && styles.optionOn]}
            onPress={() => choose(s)}
            accessibilityLabel={`Wind rose boat shape ${BOAT_SHAPE_LABELS[s]}`}
            accessibilityState={{ selected: shape === s }}
            testID={`boat-shape-${s}`}
          >
            <Text style={[styles.optionText, shape === s && styles.optionTextOn]}>
              {BOAT_SHAPE_LABELS[s]}
              {s === DEFAULT_BOAT_SHAPE ? ' (default)' : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </ButtonRow>
      <Text style={styles.note}>The boat drawn at the centre of the wind rose (Sailing → Route Map, Route Review & Edit and Add Waypoint).</Text>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  option: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 7 },
  optionOn: { backgroundColor: '#0066CC' },
  optionText: { color: '#0066CC', fontWeight: '600' },
  optionTextOn: { color: '#FFF' },
  note: { fontSize: 11, color: '#777', marginTop: 6, fontStyle: 'italic' },
});
