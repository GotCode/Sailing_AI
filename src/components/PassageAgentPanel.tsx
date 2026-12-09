// Passage → Passage Plan: the server's passage agent (v3.1 #9). It fetches a new NOAA GRIB every
// 24 h for the watched passage, re-checks the passage with it and says when the passage plan
// should be updated; "Update passage plan" then plans it again on this device.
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
} from '../services/passageAgentClient';
import { loadNoaaGribSettings } from '../services/noaaGribSettings';
import { replanPassage } from '../services/passageReplan';
import { errorMessage, reportError, reportStatus } from '../services/statusBus';
import { formatUtc } from '../utils/sun';

const when = (iso?: string) => (iso ? formatUtc(new Date(iso)) : '—');

export default function PassageAgentPanel({ route }: { route: Route | null }) {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refreshServer = useCallback(async () => {
    if (!agentAvailable()) return;
    try {
      setStatus(await getAgentStatus());
    } catch {
      setStatus(null); // the server may be out of reach at sea: planning still works offline
    }
  }, []);

  useEffect(() => {
    refreshServer();
  }, [route?.id, refreshServer]);

  const watchOnServer = async () => {
    if (!route) return;
    setBusy('register');
    try {
      const body = agentPassageBody(route, await loadNoaaGribSettings());
      setStatus(await registerAgentPassage(body));
      reportStatus('success', 'Server agent', `Watching "${body.name}"${body.gribRefresh ? ': new NOAA GRIB every 24 h' : ''}`);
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
      reportStatus('success', 'Passage plan', `Updated with ${next.passagePlan?.forecastLabel ?? 'the new forecast'}: see the new plan below`);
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

      <GroupBox title="Server agent: new NOAA forecast" style={styles.box}>
        {agentAvailable() ? (
          <ButtonRow>
            {watching ? (
              <Text style={styles.ok} testID="agent-watching">
                ✓ The server is watching this passage
                {status?.lastGribCycle ? ` · NOAA GRIB ${status.lastGribCycle}` : ''}
                {status?.nextGribAt ? ` · next ${when(status.nextGribAt)}` : ''}
              </Text>
            ) : (
              <TouchableOpacity style={styles.secondary} onPress={watchOnServer} disabled={!!busy} accessibilityLabel="Let the server watch this passage">
                <Text style={styles.secondaryText}>Let the server watch this passage</Text>
              </TouchableOpacity>
            )}
            {busy === 'register' ? <ActivityIndicator size="small" color="#0066CC" /> : null}
          </ButtonRow>
        ) : null}
        <Text style={styles.note}>
          {agentAvailable()
            ? 'The server fetches a new NOAA GRIB every 24 hours, re-checks this passage with it and tells you (push notification) when the plan should be updated.'
            : 'Sign in to a Sailing AI account to let the server fetch a new NOAA GRIB every 24 hours and tell you when the passage plan should be updated.'}
        </Text>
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
  note: { fontSize: 11, color: '#777', marginTop: 6, fontStyle: 'italic' },
  primary: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
});
