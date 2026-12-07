// Passage tab (v3.0 #2A): getting ready for the passage. The pre-departure checklist lives here
// (shared with the route planned on the Sailing tab), with the plan of the active route.
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import InnerTabs, { ButtonRow, GroupBox } from '../components/InnerTabs';
import PreDepartureChecklist from '../components/PreDepartureChecklist';
import PassagePlanSummaryCard from '../components/PassagePlanSummaryCard';
import { ChecklistItem, Route } from '../types/sailing';
import { loadChecklist, setChecklist, subscribeChecklist, toggleChecklist } from '../services/checklistStore';
import { checklistStatus, createChecklist } from '../utils/preDepartureChecklist';
import { reportError, reportStatus } from '../services/statusBus';
import { formatCoordsDM } from '../utils/coordinateParser';

export default function PassageScreen() {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [route, setRoute] = useState<Route | null>(null);

  useEffect(() => {
    loadChecklist();
    return subscribeChecklist(setItems);
  }, []);

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem('activeRoute')
        .then((raw) => setRoute(raw ? (JSON.parse(raw) as Route) : null))
        .catch((e) => reportError('Passage', e));
    }, [])
  );

  const status = checklistStatus(items);
  const resetChecklist = () => {
    setChecklist(createChecklist());
    reportStatus('info', 'Passage', 'Checklist reset for a new passage');
  };

  const start = route?.waypoints?.[0];
  const end = route?.waypoints?.[route.waypoints.length - 1];

  return (
    <InnerTabs
      tabs={[
        {
          key: 'checklist',
          label: 'Pre-departure Checklist',
          badge: status.ready ? '✓' : `${status.done}/${status.total}`,
          render: () => (
            <View style={styles.pad}>
              <PreDepartureChecklist items={items} onToggle={toggleChecklist} />
              <ButtonRow style={styles.actions}>
                <TouchableOpacity style={styles.secondary} onPress={resetChecklist} accessibilityLabel="Reset the checklist">
                  <Text style={styles.secondaryText}>Reset for new passage</Text>
                </TouchableOpacity>
              </ButtonRow>
              <Text style={styles.help}>
                The checklist is saved on this device and with the route when you plan or save it on the Sailing tab.
              </Text>
            </View>
          ),
        },
        {
          key: 'plan',
          label: 'Passage Plan',
          render: () =>
            route ? (
              <View>
                <GroupBox title={route.name}>
                  {start && end ? (
                    <>
                      <Text style={styles.line}>From: {formatCoordsDM(start.coordinates.latitude, start.coordinates.longitude)}</Text>
                      <Text style={styles.line}>To: {formatCoordsDM(end.coordinates.latitude, end.coordinates.longitude)}</Text>
                    </>
                  ) : null}
                  <Text style={styles.line}>Waypoints: {route.waypoints.length}</Text>
                </GroupBox>
                {route.passagePlan ? (
                  <View style={styles.pad}>
                    <PassagePlanSummaryCard plan={route.passagePlan} />
                  </View>
                ) : null}
              </View>
            ) : (
              <GroupBox title="No active passage">
                <Text style={styles.help}>Plan a route on the Sailing tab and export it to make it the active passage.</Text>
              </GroupBox>
            ),
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 12 },
  actions: { marginTop: 10 },
  help: { fontSize: 12, color: '#666', marginTop: 8 },
  line: { fontSize: 13, color: '#333', marginBottom: 3 },
  secondary: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
});
