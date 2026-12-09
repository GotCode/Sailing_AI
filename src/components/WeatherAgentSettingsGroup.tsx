// Settings → Weather Agent (v3.1 #8): NWS storm and hurricane warnings for the route, checked
// every N hours (default 12), and every hour while a hurricane warning is active for the region.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { GroupBox } from './InnerTabs';
import NumberStepper from './NumberStepper';
import { AgentSettings, DEFAULT_AGENT_SETTINGS, loadAgentSettings, saveAgentSettings } from '../services/stormAlertService';
import { HURRICANE_CHECK_HOURS, STORM_EVENTS } from '@sailing-ai/shared';
import { reportError } from '../services/statusBus';
import { opLog } from '../services/operationLog';

export default function WeatherAgentSettingsGroup() {
  const [s, setS] = useState<AgentSettings>(DEFAULT_AGENT_SETTINGS);
  useEffect(() => {
    loadAgentSettings().then(setS);
  }, []);
  const save = async (next: Partial<AgentSettings>) => {
    try {
      const v = await saveAgentSettings({ ...s, ...next });
      setS(v);
      opLog('settings', 'Weather Agent settings saved', `storm alerts ${v.stormAlerts ? 'on' : 'off'}, every ${v.stormCheckHours} h`);
    } catch (e) {
      reportError('Weather Agent settings', e);
    }
  };

  return (
    <GroupBox title="Storm & hurricane warnings (NWS)">
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Check warnings for the route</Text>
          <Text style={styles.help}>US National Weather Service active alerts (api.weather.gov) at points along the route.</Text>
        </View>
        <Switch value={s.stormAlerts} onValueChange={(v) => save({ stormAlerts: v })} trackColor={{ false: '#DDD', true: '#0066CC' }} accessibilityLabel="Check storm warnings" />
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Check every</Text>
          <Text style={styles.help}>
            Default 12 h. While a hurricane or tropical storm warning is active for the boat's region, the server checks every{' '}
            {HURRICANE_CHECK_HOURS} h.
          </Text>
        </View>
        <NumberStepper
          value={s.stormCheckHours}
          onChange={(v) => save({ stormCheckHours: v })}
          min={1}
          max={48}
          unit="h"
          accessibilityLabel="Storm check interval in hours"
          testID="storm-check-hours"
        />
      </View>
      <Text style={styles.help}>
        Reported: {STORM_EVENTS.slice(0, 8).join(', ')} and others, and any alert of Severe or Extreme severity. NWS covers US
        coastal and offshore waters only; elsewhere use your national weather service. The server agent uses this interval
        for the passage it watches (Passage → Passage Plan) and sends a push notification for each new warning.
      </Text>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#EEE' },
  label: { fontSize: 14, fontWeight: '600', color: '#333' },
  help: { fontSize: 11, color: '#777', marginTop: 4, lineHeight: 16 },
});
