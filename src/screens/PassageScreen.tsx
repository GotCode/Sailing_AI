// Passage tab (v3.0 #2A): getting ready for the passage. The pre-departure checklist lives here
// (shared with the route planned on the Sailing tab), with the passage plan.
// v3.1 #6: "Auto Create Passage Route" opens Passage Plan straight away with the new plan, its
// average speed and waypoints; it becomes the active passage with "Make Active Passage".
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import InnerTabs, { ButtonRow, GroupBox } from '../components/InnerTabs';
import PreDepartureChecklist from '../components/PreDepartureChecklist';
import PassagePlanSummaryCard from '../components/PassagePlanSummaryCard';
import PassageAgentPanel from '../components/PassageAgentPanel';
import { ChecklistItem, Route, Waypoint } from '../types/sailing';
import { loadChecklist, setChecklist, subscribeChecklist, toggleChecklist } from '../services/checklistStore';
import { checklistStatus, checklistWarning, createChecklist } from '../utils/preDepartureChecklist';
import { reportError, reportStatus } from '../services/statusBus';
import { formatCoordsDM } from '../utils/coordinateParser';
import { subscribePlannedPassages, updatePlannedPassage } from '../services/plannedPassages';
import { opLog } from '../services/operationLog';
import { formatUtc } from '../utils/sun';
import { agentAvailable, agentPassageBody, registerAgentPassage } from '../services/passageAgentClient';
import { loadNoaaGribSettings } from '../services/noaaGribSettings';

const ACTIVE_ROUTE_STORAGE = 'activeRoute';

function WaypointTable({ waypoints }: { waypoints: Waypoint[] }) {
  const cols: { title: string; width: number; value: (w: Waypoint) => string }[] = [
    { title: 'Waypoint', width: 110, value: (w) => w.name },
    { title: 'ETA (UTC)', width: 120, value: (w) => (w.estimatedArrival ? formatUtc(new Date(w.estimatedArrival)).replace(' UTC', '') : '—') },
    { title: 'Leg', width: 70, value: (w) => (w.legDistance ? `${w.legDistance.toFixed(1)} nm` : '—') },
    // v3.1.4: the leg's planned course, and SOG named as the estimate it is
    { title: 'Heading', width: 70, value: (w) => (typeof w.cog === 'number' && Number.isFinite(w.cog) ? `${String(Math.round(((w.cog % 360) + 360) % 360)).padStart(3, '0')}°` : '—') },
    { title: 'Est. SOG', width: 70, value: (w) => (w.sog ? `${w.sog.toFixed(1)} kt` : '—') },
    { title: 'Wind', width: 90, value: (w) => (w.weatherForecast ? `${w.weatherForecast.windSpeed.toFixed(0)} kt ${Math.round(w.weatherForecast.windDirection ?? 0)}°` : '—') },
    { title: 'Waves', width: 60, value: (w) => (w.weatherForecast?.waveHeight ? `${w.weatherForecast.waveHeight.toFixed(1)} m` : '—') },
    {
      title: 'Sails / engine',
      width: 220,
      value: (w) => (w.useEngine ? 'Engine' : w.sailConfiguration ?? '—') + ((w as any).isHeaveTo ? ' · heave-to' : (w as any).isThrottled ? ' · slow down' : ''),
    },
  ];
  return (
    <ScrollView horizontal>
      <View>
        <View style={[styles.tr, styles.th]}>
          {cols.map((c) => (
            <Text key={c.title} style={[styles.thText, { width: c.width }]}>
              {c.title}
            </Text>
          ))}
        </View>
        {waypoints.map((w, i) => (
          <View key={w.id ?? i} style={[styles.tr, i % 2 === 1 && styles.alt]} testID="passage-plan-waypoint">
            {cols.map((c) => (
              <Text key={c.title} style={[styles.td, { width: c.width }]}>
                {c.value(w)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function RouteHeader({ route }: { route: Route }) {
  const start = route.waypoints?.[0];
  const end = route.waypoints?.[route.waypoints.length - 1];
  const p = route.passagePlan;
  return (
    <>
      {start && end ? (
        <>
          <Text style={styles.line}>From: {formatCoordsDM(start.coordinates.latitude, start.coordinates.longitude)}</Text>
          <Text style={styles.line}>To: {formatCoordsDM(end.coordinates.latitude, end.coordinates.longitude)}</Text>
        </>
      ) : null}
      <Text style={styles.line} testID="passage-plan-facts">
        Waypoints: {route.waypoints.length}
        {p?.distanceNm !== undefined ? ` · ${p.distanceNm.toFixed(1)} nm` : ''}
        {p?.averageSpeedKts !== undefined ? ` · average speed ${p.averageSpeedKts.toFixed(1)} kts` : ''}
      </Text>
    </>
  );
}

export default function PassageScreen() {
  const navRoute = useRoute<any>();
  const navigation = useNavigation<any>();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [active, setActive] = useState<Route | null>(null);
  const [planned, setPlanned] = useState<Route[]>([]);
  const [tab, setTab] = useState<string>('checklist');

  useEffect(() => {
    loadChecklist();
    return subscribeChecklist(setItems);
  }, []);
  useEffect(() => subscribePlannedPassages(setPlanned), []);

  // Opened from "Auto Create Passage Route": go to Passage Plan (v3.1 #6)
  useEffect(() => {
    const wanted = navRoute.params?.tab;
    if (wanted) {
      setTab(wanted);
      navigation.setParams?.({ tab: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRoute.params?.tab, navRoute.params?.routeId]);

  const loadActive = useCallback(() => {
    AsyncStorage.getItem(ACTIVE_ROUTE_STORAGE)
      .then((raw) => setActive(raw ? (JSON.parse(raw) as Route) : null))
      .catch((e) => reportError('Passage', e));
  }, []);
  useFocusEffect(loadActive);

  const status = checklistStatus(items);
  const resetChecklist = () => {
    setChecklist(createChecklist());
    reportStatus('info', 'Passage', 'Checklist reset for a new passage');
  };

  const latest = planned[0] ?? null;

  /** Keep a changed plan (e.g. the server tracking tick) in the plan list and the active passage */
  const saveRoute = async (route: Route) => {
    await updatePlannedPassage(route);
    if (active && active.id === route.id) {
      const next = { ...active, serverNoaaTracking: route.serverNoaaTracking };
      await AsyncStorage.setItem(ACTIVE_ROUTE_STORAGE, JSON.stringify(next));
      setActive(next);
    }
  };
  const latestIsActive = !!latest && !!active && latest.id === active.id;

  const makeActive = async (route: Route) => {
    try {
      const withChecklist = { ...route, checklist: items };
      await AsyncStorage.setItem(ACTIVE_ROUTE_STORAGE, JSON.stringify(withChecklist));
      setActive(withChecklist);
      opLog('route', 'Make Active Passage', route.name);
      // Ticked "Server agent: new NOAA forecast": keep the server's tracking in step with it
      if (withChecklist.serverNoaaTracking && !agentAvailable()) {
        reportStatus('warning', 'Server agent', 'Active passage is NOT tracked by the server (no Sailing AI server or not signed in): check the forecast yourself during the passage.');
      }
      if (withChecklist.serverNoaaTracking && agentAvailable()) {
        loadNoaaGribSettings()
          .then((grib) => registerAgentPassage(agentPassageBody(withChecklist, grib)))
          .then(() => opLog('route', 'Passage registered with the server agent', route.name))
          .catch((e) => reportError('Server agent', e));
      }
      const warning = checklistWarning(items);
      reportStatus(
        warning ? 'warning' : 'success',
        'Passage',
        warning ? `Active passage set. ${warning}` : 'Active passage set: it is on the Route tab and watched by the Monitor Agent'
      );
    } catch (e) {
      reportError('Passage', e);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <InnerTabs
        selectedKey={tab}
        onSelect={setTab}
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
            render: () => (
              <View>
                {latest ? (
                  <GroupBox title={latestIsActive ? 'Passage plan (active)' : 'New passage plan'} style={styles.box}>
                    <Text style={styles.forecast} testID="passage-plan-forecast">
                      {latest.passagePlan?.forecastLabel ?? latest.name}
                    </Text>
                    <RouteHeader route={latest} />
                    <ButtonRow style={styles.actions}>
                      {latestIsActive ? (
                        <Text style={styles.activeText}>✓ Active passage</Text>
                      ) : (
                        <TouchableOpacity style={styles.primary} onPress={() => makeActive(latest)} accessibilityLabel="Make Active Passage" testID="make-active-passage">
                          <Text style={styles.primaryText}>Make Active Passage</Text>
                        </TouchableOpacity>
                      )}
                    </ButtonRow>
                    {active && !latestIsActive ? (
                      <Text style={styles.activeOther} testID="other-active-passage">
                        Active passage now: {active.passagePlan?.forecastLabel ?? active.name}. Make this plan active to replace it.
                      </Text>
                    ) : null}
                    <PassageAgentPanel route={latest} onRouteChange={saveRoute} />
                    {latest.passagePlan ? <PassagePlanSummaryCard plan={latest.passagePlan} /> : null}
                    <Text style={styles.subTitle}>Waypoints</Text>
                    <WaypointTable waypoints={latest.waypoints} />
                  </GroupBox>
                ) : null}
                {!latest && active ? (
                  // Only an older active passage (made before plans were kept here): show it once
                  <GroupBox title={`Active passage: ${active.passagePlan?.forecastLabel ?? active.name}`} style={styles.box}>
                    <RouteHeader route={active} />
                    {active.passagePlan ? <PassagePlanSummaryCard plan={active.passagePlan} /> : null}
                  </GroupBox>
                ) : null}
                {!latest && !active ? (
                  <GroupBox title="No passage plan yet">
                    <Text style={styles.help}>
                      On the Sailing tab, enter the start and end points, tap "Fetch Weather", then "Auto Create Passage Route":
                      the plan opens here.
                    </Text>
                  </GroupBox>
                ) : null}
              </View>
            ),
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 12 },
  box: { marginBottom: 8 },
  actions: { marginTop: 10 },
  activeOther: { fontSize: 12, color: '#555', marginTop: 6 },
  help: { fontSize: 12, color: '#666', marginTop: 8 },
  line: { fontSize: 13, color: '#333', marginBottom: 3 },
  forecast: { fontSize: 14, fontWeight: '700', color: '#0D47A1', marginBottom: 4 },
  subTitle: { fontSize: 14, fontWeight: '700', color: '#1F3A5F', marginTop: 12, marginBottom: 4 },
  primary: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
  activeText: { color: '#2E7D32', fontWeight: '700', paddingVertical: 8 },
  tr: { flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: '#EEE' },
  th: { backgroundColor: '#E8F0F8' },
  alt: { backgroundColor: '#FAFBFC' },
  thText: { fontSize: 12, fontWeight: '700', color: '#1F3A5F', paddingHorizontal: 4 },
  td: { fontSize: 12, color: '#333', paddingHorizontal: 4 },
});
