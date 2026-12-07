// Settings → "Passage settings" group (v3.0 #5): buffer time, the speed and morning arrival hour
// used to recommend the Arrive by time on the Sailing tab, and the wind threshold to run the
// engine (moved from the Polar tab).
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { GroupBox, ButtonRow } from './InnerTabs';
import {
  DEFAULT_PASSAGE_SETTINGS,
  loadPassageSettings,
  normalizePassageSettings,
  PassageSettings,
  savePassageSettings,
} from '../services/passageSettings';
import { reportError, reportStatus } from '../services/statusBus';

type Draft = Record<keyof PassageSettings, string>;
const toDraft = (s: PassageSettings): Draft => ({
  bufferPct: String(s.bufferPct),
  planningSpeedKts: String(s.planningSpeedKts),
  arrivalHourUtc: String(s.arrivalHourUtc),
  engineThresholdKts: String(s.engineThresholdKts),
});

export default function PassageSettingsGroup() {
  const [draft, setDraft] = useState<Draft>(toDraft(DEFAULT_PASSAGE_SETTINGS));
  const [saved, setSaved] = useState<PassageSettings>(DEFAULT_PASSAGE_SETTINGS);

  useEffect(() => {
    loadPassageSettings().then((s) => {
      setSaved(s);
      setDraft(toDraft(s));
    });
  }, []);

  const preview = normalizePassageSettings(draft as any);
  const changed = JSON.stringify(preview) !== JSON.stringify(saved);

  const save = async () => {
    try {
      const s = await savePassageSettings(draft as any);
      setSaved(s);
      setDraft(toDraft(s));
      reportStatus(
        'success',
        'Passage settings',
        `Saved: buffer time ${s.bufferPct}%, ${s.planningSpeedKts} kts, arrive ${String(s.arrivalHourUtc).padStart(2, '0')}:00 UTC, engine below ${s.engineThresholdKts} kts`
      );
    } catch (e) {
      reportError('Passage settings', e);
    }
  };

  const field = (key: keyof PassageSettings, label: string, unit: string, help: string) => (
    <View style={styles.row} key={key}>
      <View style={styles.labelCol}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.help}>{help}</Text>
      </View>
      <TextInput
        style={styles.input}
        value={draft[key]}
        onChangeText={(v) => setDraft({ ...draft, [key]: v.replace(/[^0-9.]/g, '') })}
        keyboardType="numeric"
        accessibilityLabel={label}
        testID={`passage-setting-${key}`}
      />
      <Text style={styles.unit}>{unit}</Text>
    </View>
  );

  return (
    <GroupBox title="Passage settings">
      {field('bufferPct', 'Buffer time', '%', 'Extra time added to the passage time for the latest arrival (0–100%).')}
      {field('planningSpeedKts', 'Planning speed', 'kts', 'Average speed used to work out the most days a passage can take.')}
      {field('arrivalHourUtc', 'Morning arrival', ':00 UTC', 'Recommended arrival hour at the destination (default 7 = 07:00 UTC).')}
      {field(
        'engineThresholdKts',
        'Wind threshold to run engine',
        'kts',
        'The planner uses the engine when the wind is below this speed (0–20, default 3).'
      )}
      <ButtonRow style={styles.actions}>
        <TouchableOpacity style={[styles.save, !changed && styles.disabled]} onPress={save} disabled={!changed} accessibilityLabel="Save passage settings">
          <Text style={styles.saveText}>Save</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.reset} onPress={() => setDraft(toDraft(DEFAULT_PASSAGE_SETTINGS))} accessibilityLabel="Restore default passage settings">
          <Text style={styles.resetText}>Defaults</Text>
        </TouchableOpacity>
        {changed ? <Text style={styles.unsaved}>Not saved</Text> : null}
      </ButtonRow>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EEE', gap: 8 },
  labelCol: { flex: 1 },
  label: { fontSize: 14, fontWeight: '600', color: '#333' },
  help: { fontSize: 11, color: '#777', marginTop: 2 },
  input: { width: 70, borderWidth: 1, borderColor: '#CCC', borderRadius: 6, padding: 8, fontSize: 14, textAlign: 'right', backgroundColor: '#FFF' },
  unit: { width: 58, fontSize: 13, color: '#555' },
  actions: { marginTop: 10 },
  save: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 18, paddingVertical: 8 },
  disabled: { opacity: 0.45 },
  saveText: { color: '#FFF', fontWeight: '600' },
  reset: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 7 },
  resetText: { color: '#0066CC', fontWeight: '600' },
  unsaved: { fontSize: 12, color: '#E65100' },
});
