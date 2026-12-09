// Passage → Passage Plan: storm and hurricane warnings for the route (NWS, v3.1 #8) and the
// server's passage agent, which re-checks the route on a schedule and fetches a new NOAA GRIB
// every 24 h, saying when the passage plan should be updated (v3.1 #9).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Route } from '../types/sailing';
import { ButtonRow, GroupBox } from './InnerTabs';
import { StormAlert } from '@sailing-ai/shared';
import { checkRouteStorms, lastStormCheck, loadAgentSettings, StormCheckResult } from '../services/stormAlertService';
import {
  acknowledgeGribUpdate,
  agentAvailable,
  agentPassageBody,
  AgentStatus,
  getAgentStatus,
  registerAgentPassage,
} from '../services/passageAgentClient';
import { loadNoaaGribSettings } from '../services/noaaGribSettings';
import { replanPassage } from '../services/passageReplan';
import { errorMessage, reportError, reportStatus } from '../services/statusBus';
import { formatUtc } from '../utils/sun';

const when = (iso?: string) => (iso ? formatUtc(new Date(iso)) : '—');

function AlertItem({ a }: { a: StormAlert }) {
  return (
    <View style={[styles.alert, a.hurricane ? styles.hurricane : a.severity === 'Extreme' || a.severity === 'Severe' ? styles.severe : styles.moderate]} testID="storm-alert">
      <Text style={styles.alertTitle}>
        {a.hurricane ? '🌀 ' : '⛈ '}
        {a.event} · {a.severity}
      </Text>
      <Text style={styles.alertText}>{a.headline}</Text>
      {a.areaDesc ? <Text style={styles.alertSmall}>{a.areaDesc.slice(0, 200)}</Text> : null}
      <Text style={styles.alertSmall}>
        {a.onset ? `From ${when(a.onset)}` : ''}
        {a.expires ? ` · until ${when(a.expires)}` : ''}
        {a.senderName ? ` · ${a.senderName}` : ''}
      </Text>
    </View>
  );
}

export default function PassageAgentPanel({ route }: { route: Route | null }) {
  const [check, setCheck] = useState<StormCheckResult | null>(null);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);

  const points = route?.waypoints?.map((w) => w.coordinates ?? { latitude: w.latitude, longitude: w.longitude }) ?? [];

  const runCheck = useCallback(async () => {
    if (!points.length) return;
    setBusy('storms');
    try {
      const settings = await loadAgentSettings();
      const r = await checkRouteStorms(points, { checkHours: settings.stormCheckHours });
      setCheck(r);
      if (r.alerts.length) {
        reportStatus(r.alerts.some((a) => a.hurricane) ? 'error' : 'warning', 'Storm alerts', `${r.alerts.length} warning(s) on the route: ${r.alerts.map((a) => a.event).join(', ')}`);
      } else {
        reportStatus('info', 'Storm alerts', r.outsideCoverage ? 'Route outside the NWS area: no NWS warnings available' : 'No storm or hurricane warnings on the route');
      }
    } catch (e) {
      reportError('Storm alerts', e);
    } finally {
      setBusy(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.id]);

  const refreshServer = useCallback(async () => {
    if (!agentAvailable()) return;
    try {
      setStatus(await getAgentStatus());
    } catch {
      setStatus(null); // the server may be out of reach at sea: the device check still works
    }
  }, []);

  // On open: show the last check, and check again when it is due
  useEffect(() => {
    (async () => {
      const settings = await loadAgentSettings();
      setEnabled(settings.stormAlerts);
      const last = await lastStormCheck();
      setCheck(last);
      if (settings.stormAlerts && points.length && (!last || new Date(last.nextCheckAt).getTime() <= Date.now())) runCheck();
      refreshServer();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.id]);

  const watchOnServer = async () => {
    if (!route) return;
    setBusy('register');
    try {
      const body = agentPassageBody(route, await loadAgentSettings(), await loadNoaaGribSettings());
      setStatus(await registerAgentPassage(body));
      reportStatus('success', 'Server agent', `Watching "${body.name}": storm check every ${body.stormCheckHours} h${body.gribRefresh ? ', new NOAA GRIB every 24 h' : ''}`);
    } catch (e) {
      reportError('Server agent', e);
    } finally {
      setBusy(null);
    }
  };

  const updatePlan = async () => {
    if (!route) return;
    setBusy('replan');
    try {
      const next = await replanPassage(route);
      reportStatus('success', 'Passage plan', `Updated with ${next.passagePlan?.forecastLabel ?? 'the new forecast'}: see the new plan below, or Compare Routes`);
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

  if (!route) return null;
  const serverAlerts = status?.registered ? status.alerts ?? [] : [];
  const alerts: StormAlert[] = [...(check?.alerts ?? [])];
  for (const a of serverAlerts) if (!alerts.some((x) => x.id === a.id)) alerts.push(a);
  const update = status?.gribUpdate && !status.gribUpdate.acknowledged ? status.gribUpdate : null;
  const watching = !!status?.registered && status.routeId === route.id;

  return (
    <View>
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

      <GroupBox title="Storm & hurricane warnings (NWS)" style={styles.box}>
        {!enabled ? (
          <Text style={styles.small}>Turned off in Settings → Weather Agent.</Text>
        ) : (
          <>
            <Text style={styles.small} testID="storm-check-status">
              {check
                ? `Checked ${when(check.checkedAt)} · next ${when(status?.registered && status.nextStormCheckAt ? status.nextStormCheckAt : check.nextCheckAt)}`
                : 'Not checked yet'}
              {alerts.some((a) => a.hurricane) ? ' · hurricane warning: checked every hour' : ''}
            </Text>
            {alerts.length === 0 && check ? (
              <Text style={styles.ok}>
                {check.outsideCoverage
                  ? 'The route is outside the NWS area (US waters): no NWS warnings are available here — use your national weather service.'
                  : '✓ No storm or hurricane warnings on the route.'}
              </Text>
            ) : null}
            {alerts.map((a) => (
              <AlertItem key={a.id} a={a} />
            ))}
            {check?.errors.length ? <Text style={styles.warn}>Could not reach NWS for some points: {check.errors[0]}</Text> : null}
          </>
        )}
        <ButtonRow style={{ marginTop: 8 }}>
          <TouchableOpacity style={styles.secondary} onPress={runCheck} disabled={!!busy || !enabled} accessibilityLabel="Check storm warnings now">
            <Text style={styles.secondaryText}>Check now</Text>
          </TouchableOpacity>
          {agentAvailable() ? (
            watching ? (
              <Text style={styles.ok}>✓ The server is watching this passage{status?.lastGribCycle ? ` · NOAA GRIB ${status.lastGribCycle}` : ''}</Text>
            ) : (
              <TouchableOpacity style={styles.secondary} onPress={watchOnServer} disabled={!!busy} accessibilityLabel="Let the server watch this passage">
                <Text style={styles.secondaryText}>Let the server watch this passage</Text>
              </TouchableOpacity>
            )
          ) : null}
          {busy === 'storms' || busy === 'register' ? <ActivityIndicator size="small" color="#0066CC" /> : null}
        </ButtonRow>
        {!agentAvailable() ? (
          <Text style={styles.note}>
            Sign in to a Sailing AI account to let the server check the route on a schedule and fetch a new NOAA GRIB every
            24 hours, with push notifications.
          </Text>
        ) : null}
      </GroupBox>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginBottom: 8 },
  updateBox: { marginBottom: 8, borderColor: '#FFB74D', backgroundColor: '#FFF8E1' },
  updateText: { fontSize: 13, fontWeight: '600', color: '#E65100' },
  small: { fontSize: 12, color: '#555', marginTop: 3 },
  ok: { fontSize: 12, color: '#2E7D32', marginTop: 4, flexShrink: 1 },
  warn: { fontSize: 12, color: '#E65100', marginTop: 4 },
  note: { fontSize: 11, color: '#777', marginTop: 6, fontStyle: 'italic' },
  alert: { borderRadius: 6, padding: 8, marginTop: 6, borderLeftWidth: 4 },
  hurricane: { backgroundColor: '#FFEBEE', borderLeftColor: '#B71C1C' },
  severe: { backgroundColor: '#FFF3E0', borderLeftColor: '#E65100' },
  moderate: { backgroundColor: '#E3F2FD', borderLeftColor: '#1565C0' },
  alertTitle: { fontSize: 13, fontWeight: '700', color: '#333' },
  alertText: { fontSize: 12, color: '#333', marginTop: 2 },
  alertSmall: { fontSize: 11, color: '#666', marginTop: 2 },
  primary: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
});
