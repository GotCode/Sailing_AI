// Passage → Passage Plan, inside each plan (v3.1.3): the "Server agent: new NOAA forecast"
// checkbox. Ticked, the passage is registered with the server's passage agent using the
// Settings → NOAA GRIB configuration; the server starts tracking at the plan's departure time,
// fetches a new NOAA GRIB every 24 h, re-checks the passage with it and says (push notification
// and here) when the plan should be updated. "Update passage plan" then plans it again here.
// Unticked, the server stops tracking it. The tick is saved with the plan even when not signed
// in or offline; the plan is registered as soon as the app is signed in and reaches the server.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Route } from '../types/sailing';
import { ButtonRow, GroupBox } from './InnerTabs';
import {
  acknowledgeGribUpdate,
  agentAvailable,
  agentPassageBody,
  AgentStatus,
  getAgentStatus,
  registerAgentPassage,
  serverHost,
  serverReachable,
  stopAgentPassage,
} from '../services/passageAgentClient';
import { DEMO_MODE } from '../config/api';
import { loadNoaaGribSettings, NoaaGribSettings } from '../services/noaaGribSettings';
import { replanPassage } from '../services/passageReplan';
import { errorMessage, reportError, reportStatus } from '../services/statusBus';
import { formatUtc } from '../utils/sun';
import { needsRegistration, serverTrackingState, serverUnavailableReason } from '../utils/serverTracking';

const when = (iso?: string | Date) => (iso ? formatUtc(new Date(iso)) : '—');

interface Props {
  route: Route;
  /** Save the changed plan (the checkbox is kept with it) */
  onRouteChange: (route: Route) => Promise<void> | void;
}

export default function PassageAgentPanel({ route, onRouteChange }: Props) {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [grib, setGrib] = useState<NoaaGribSettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const signedIn = agentAvailable();

  const refresh = useCallback(async () => {
    loadNoaaGribSettings().then(setGrib).catch(() => setGrib(null));
    if (!DEMO_MODE) serverReachable().then(setReachable);
    if (!agentAvailable()) return;
    try {
      setStatus(await getAgentStatus());
    } catch {
      setStatus(null); // the server may be out of reach at sea: planning still works offline
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [route.id, refresh]);

  const input = {
    checked: !!route.serverNoaaTracking,
    signedIn,
    serverRefresh: grib?.serverRefresh ?? true,
    status,
    routeId: route.id,
    demo: DEMO_MODE,
    serverReachable: reachable,
    serverHost: serverHost(),
  };
  const state = serverTrackingState(input);

  // Ticked before signing in or while offline: register it now that the server answers
  const pending = needsRegistration(input);
  useEffect(() => {
    if (!pending) return;
    loadNoaaGribSettings()
      .then((g) => registerAgentPassage(agentPassageBody(route, g)))
      .then((next) => {
        setStatus(next);
        reportStatus('success', 'Server agent', `"${route.name}" sent to the server: tracking starts at departure`);
      })
      .catch((e) => reportError('Server agent', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, route.id]);

  const toggle = async () => {
    const on = !route.serverNoaaTracking;
    setBusy('toggle');
    try {
      if (on && !agentAvailable()) {
        // Off-grid / not signed in: keep the choice with the plan; it is sent later
        await onRouteChange({ ...route, serverNoaaTracking: true });
        reportStatus(
          'warning',
          'Server agent',
          `Saved with the plan, but the server is NOT tracking it: ${serverUnavailableReason(input) ?? 'not signed in.'} Check the forecast yourself.`
        );
      } else if (on) {
        const body = agentPassageBody(route, await loadNoaaGribSettings());
        const next = await registerAgentPassage(body);
        setStatus(next);
        await onRouteChange({ ...route, serverNoaaTracking: true });
        reportStatus(
          'success',
          'Server agent',
          next.waitingForDeparture
            ? `"${body.name}": the server starts tracking at departure, ${when(next.nextGribAt)}`
            : `"${body.name}": the server is tracking it now`
        );
      } else {
        if (agentAvailable() && status?.registered && status.routeId === route.id) setStatus(await stopAgentPassage());
        await onRouteChange({ ...route, serverNoaaTracking: false });
        reportStatus('info', 'Server agent', 'The server no longer tracks this passage');
      }
    } catch (e) {
      reportError('Server agent', e);
    } finally {
      setBusy(null);
    }
  };

  const updatePlan = async () => {
    setBusy('replan');
    try {
      const next = await replanPassage(route);
      reportStatus('success', 'Passage plan', `Updated with ${next.passagePlan?.forecastLabel ?? 'the new forecast'}: see the new plan`);
      if (agentAvailable()) setStatus(await acknowledgeGribUpdate().catch(() => status));
    } catch (e) {
      reportError('Passage plan', e, `The plan was not updated: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const dismissUpdate = async () => {
    try {
      setStatus(await acknowledgeGribUpdate());
    } catch (e) {
      reportError('Server agent', e);
    }
  };

  const update = state.tracking && status?.gribUpdate && !status.gribUpdate.acknowledged ? status.gribUpdate : null;

  return (
    <View style={styles.wrap}>
      {update ? (
        <GroupBox title="New forecast: update the passage plan" style={styles.updateBox}>
          <Text style={styles.updateText} testID="grib-update-message">
            {update.message}
          </Text>
          {update.changes.slice(0, 6).map((c, i) => (
            <Text key={i} style={styles.small}>
              • {c}
            </Text>
          ))}
          <ButtonRow style={{ marginTop: 8 }}>
            <TouchableOpacity style={styles.primary} onPress={updatePlan} disabled={!!busy} accessibilityLabel="Update passage plan">
              <Text style={styles.primaryText}>Update passage plan</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondary} onPress={dismissUpdate} disabled={!!busy} accessibilityLabel="Dismiss the forecast update">
              <Text style={styles.secondaryText}>Dismiss</Text>
            </TouchableOpacity>
            {busy === 'replan' ? <ActivityIndicator size="small" color="#0066CC" /> : null}
          </ButtonRow>
        </GroupBox>
      ) : null}

      {state.alert ? (
        <View
          style={[styles.alert, state.alert.level === 'danger' ? styles.alertDanger : styles.alertCaution]}
          accessibilityRole="alert"
          testID="server-tracking-alert"
        >
          <Text style={[styles.alertText, state.alert.level === 'danger' ? styles.alertDangerText : styles.alertCautionText]}>{state.alert.text}</Text>
        </View>
      ) : null}
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.check, !state.canToggle && styles.checkOff]}
          onPress={toggle}
          disabled={!state.canToggle || !!busy}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!route.serverNoaaTracking, disabled: !state.canToggle }}
          accessibilityLabel="Server agent: new NOAA forecast"
          testID="server-noaa-tracking"
        >
          <Text style={styles.box}>{route.serverNoaaTracking ? '☑' : '☐'}</Text>
          <Text style={styles.label}>Server agent: new NOAA forecast</Text>
        </TouchableOpacity>
        {busy === 'toggle' ? <ActivityIndicator size="small" color="#0066CC" /> : null}
      </View>
      <Text style={[styles.note, state.warning && styles.warn]} testID="server-noaa-tracking-status">
        {state.message(when)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  checkOff: { opacity: 0.5 },
  box: { fontSize: 20, color: '#0066CC' },
  label: { fontSize: 14, fontWeight: '600', color: '#1F3A5F' },
  note: { fontSize: 11, color: '#666', marginTop: 2, fontStyle: 'italic' },
  warn: { color: '#E65100', fontStyle: 'normal' },
  alert: { borderWidth: 1, borderRadius: 6, padding: 8, marginBottom: 6 },
  alertDanger: { backgroundColor: '#FFEBEE', borderColor: '#E53935' },
  alertCaution: { backgroundColor: '#FFF8E1', borderColor: '#FFB300' },
  alertText: { fontSize: 13, fontWeight: '600' },
  alertDangerText: { color: '#B71C1C' },
  alertCautionText: { color: '#8D6E00' },
  updateBox: { marginBottom: 8, borderColor: '#FFB74D', backgroundColor: '#FFF8E1' },
  updateText: { fontSize: 13, fontWeight: '600', color: '#E65100' },
  small: { fontSize: 12, color: '#555', marginTop: 3 },
  primary: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
});
