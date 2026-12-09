// Settings → Operation Log (v3.1 #12): when on, every action of the subsystems (weather, auto
// route, GRIB, storm alerts, ...) is written with its timestamp to "Sailing_AI_Run.log" in the
// app's folder. The newest lines can be viewed here.
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { ButtonRow, GroupBox } from './InnerTabs';
import { getOperationLog, OPERATION_LOG_FILE } from '../services/operationLog';
import { reportError, reportStatus } from '../services/statusBus';

export default function OperationLogSettings() {
  const log = getOperationLog();
  const [on, setOn] = useState(log.isEnabled());
  const [tail, setTail] = useState<string[] | null>(null);

  useEffect(() => log.subscribe(setOn), [log]);

  const toggle = async (v: boolean) => {
    try {
      await log.setEnabled(v);
      reportStatus('info', 'Operation log', v ? `On: writing to ${OPERATION_LOG_FILE}` : 'Off');
    } catch (e) {
      reportError('Operation log', e);
    }
  };

  const show = async () => {
    const text = await log.read();
    setTail(text.trim() ? text.trim().split('\n').slice(-30).reverse() : []);
  };

  return (
    <GroupBox title="Operation log">
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Log operations</Text>
          <Text style={styles.help}>
            Writes one line per action — time (UTC), subsystem (weather, auto-route, grib, storm-alerts, ...) and what was done
            — to {OPERATION_LOG_FILE}. Works offline. Off by default.
          </Text>
        </View>
        <Switch value={on} onValueChange={toggle} trackColor={{ false: '#DDD', true: '#0066CC' }} accessibilityLabel="Operation log" testID="operation-log-switch" />
      </View>
      <Text style={styles.small} selectable>
        File: {log.fileLocation()}
      </Text>
      <ButtonRow style={{ marginTop: 8 }}>
        <TouchableOpacity style={styles.button} onPress={show} accessibilityLabel="Show the latest operation log lines">
          <Text style={styles.buttonText}>Show latest</Text>
        </TouchableOpacity>
      </ButtonRow>
      {tail ? (
        tail.length ? (
          <ScrollView style={styles.box} nestedScrollEnabled>
            {tail.map((l, i) => (
              <Text key={i} style={styles.line} selectable>
                {l}
              </Text>
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.small}>The log is empty.</Text>
        )
      ) : null}
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#333' },
  help: { fontSize: 11, color: '#777', marginTop: 4, lineHeight: 16 },
  small: { fontSize: 12, color: '#555', marginTop: 6 },
  button: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  buttonText: { color: '#0066CC', fontWeight: '600' },
  box: { maxHeight: 260, marginTop: 8, backgroundColor: '#F7F9FB', borderRadius: 6, padding: 8 },
  line: { fontSize: 11, color: '#333', fontFamily: 'monospace', marginBottom: 2 },
});
