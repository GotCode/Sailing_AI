// Monitor Agent → Passage Auto Logging (v3.0 #11): records time, GPS position, wind, speed, depth,
// heading, VMG, AWS and AWA every hour until the passage is complete, into the device file
// "<passage>-<date>.log", and shows the 5 most recent entries in "Passage Log Entry".
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AutoLoggingState, ensureLocationPermission, getPassageLogger, locationHelp } from '../services/passageLogger';
import { PassageLogEntry, DEFAULT_LOG_INTERVAL_MIN, logFileName } from '../utils/passageLog';
import { GPSCoordinates, Route } from '../types/sailing';
import { ButtonRow, GroupBox } from './InnerTabs';
import { reportError, reportStatus } from '../services/statusBus';

interface Props {
  route: Route | null;
}

const dash = (v: number | null, digits = 1) => (v === null || v === undefined ? '—' : v.toFixed(digits));
const kt = (v: number | null) => (v === null || v === undefined ? '—' : `${v.toFixed(1)} kt`);
const pos = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;

const COLUMNS: { title: string; width: number; value: (e: PassageLogEntry) => string }[] = [
  { title: 'Time (UTC)', width: 112, value: (e) => e.time.slice(5, 16).replace('T', ' ') },
  { title: 'GPS', width: 170, value: (e) => pos(e.latitude, e.longitude) },
  { title: 'Wind', width: 84, value: (e) => (e.twsKts === null ? '—' : `${dash(e.twsKts)} kt ${e.twdDeg ?? '—'}°`) },
  { title: 'Speed', width: 60, value: (e) => kt(e.sogKts) },
  { title: 'Depth', width: 56, value: (e) => (e.depthM === null ? '—' : `${dash(e.depthM)} m`) },
  { title: 'Heading', width: 64, value: (e) => (e.headingDeg === null ? '—' : `${e.headingDeg}°`) },
  { title: 'VMG', width: 60, value: (e) => kt(e.vmgKts) },
  { title: 'AWS', width: 60, value: (e) => kt(e.awsKts) },
  { title: 'AWA', width: 56, value: (e) => (e.awaDeg === null ? '—' : `${e.awaDeg}°`) },
];

export default function AutoLoggingPanel({ route }: Props) {
  const logger = getPassageLogger();
  const [state, setState] = useState<AutoLoggingState | null>(logger.getState());
  const [recent, setRecent] = useState<PassageLogEntry[]>(logger.getRecent());
  const [interval, setIntervalText] = useState(String(DEFAULT_LOG_INTERVAL_MIN));
  const [busy, setBusy] = useState(false);

  useEffect(
    () =>
      logger.subscribe((s, r) => {
        setState(s);
        setRecent(r);
      }),
    [logger]
  );

  const passageName = route?.name ?? 'Passage';
  const destination: GPSCoordinates | null = route?.waypoints?.length
    ? route.waypoints[route.waypoints.length - 1].coordinates
    : null;
  const running = !!state?.running;

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const minutes = Math.max(1, parseInt(interval, 10) || DEFAULT_LOG_INTERVAL_MIN);
        // Ask for location now, while the user is here: a timed entry cannot show the question
        if (!(await ensureLocationPermission())) {
          reportStatus('warning', 'Passage Auto Logging', `Location is not allowed: entries use the Sailing tab GPS tracking when it runs. ${locationHelp()}`);
        }
        await logger.start(passageName, destination, minutes);
      } else {
        await logger.stop();
      }
    } catch (e) {
      reportError('Passage Auto Logging', e);
    } finally {
      setBusy(false);
    }
  };

  const logNow = async () => {
    setBusy(true);
    await logger.logNow();
    setBusy(false);
  };

  return (
    <View>
      <GroupBox
        title="Passage Auto Logging"
        right={
          <Switch
            value={running}
            onValueChange={toggle}
            disabled={busy}
            trackColor={{ false: '#DDD', true: '#0066CC' }}
            accessibilityLabel="Passage Auto Logging"
            testID="auto-logging-switch"
          />
        }
      >
        <Text style={styles.text}>
          {running ? '✓ Logging' : '✕ Off'} · records time, GPS position, wind, speed, depth, heading, VMG, AWS and AWA every{' '}
          {state?.intervalMin ?? (parseInt(interval, 10) || DEFAULT_LOG_INTERVAL_MIN)} min until the passage is complete
          (within 0.5 nm of the destination).
        </Text>
        <View style={styles.row}>
          <Text style={styles.label}>Interval (minutes)</Text>
          <TextInput
            style={styles.input}
            value={interval}
            onChangeText={(t) => setIntervalText(t.replace(/[^0-9]/g, ''))}
            keyboardType="numeric"
            editable={!running}
            accessibilityLabel="Logging interval in minutes"
          />
        </View>
        <Text style={styles.small}>Passage: {state?.passageName ?? passageName}</Text>
        <Text style={styles.small} selectable>
          Log file: {state ? logger.fileLocation() : logFileName(passageName, new Date())}
        </Text>
        {!destination ? (
          <Text style={styles.warn}>No active route: logging runs until you stop it (export a route from the Sailing tab to stop on arrival).</Text>
        ) : null}
        {state ? (
          <Text style={styles.small}>
            Entries: {state.entriesWritten}
            {state.lastEntryAt ? ` · last ${state.lastEntryAt.slice(0, 16).replace('T', ' ')} UTC` : ''}
            {state.completedAt ? ` · passage complete ${state.completedAt.slice(0, 16).replace('T', ' ')} UTC` : ''}
          </Text>
        ) : null}
        <ButtonRow style={{ marginTop: 8 }}>
          <TouchableOpacity style={[styles.button, (!running || busy) && styles.disabled]} onPress={logNow} disabled={!running || busy} accessibilityLabel="Record a log entry now">
            <Text style={styles.buttonText}>Log entry now</Text>
          </TouchableOpacity>
        </ButtonRow>
        <Text style={styles.note}>
          Wind is the forecast at the boat's position (offline GRIB when loaded); depth is recorded when a depth sounder is
          connected. Works with no network.
        </Text>
      </GroupBox>

      <GroupBox title="Passage Log Entry">
        {recent.length === 0 ? (
          <Text style={styles.small}>No entries yet. Turn on Passage Auto Logging to start the passage log.</Text>
        ) : (
          <ScrollView horizontal>
            <View>
              <View style={[styles.tr, styles.th]}>
                {COLUMNS.map((c) => (
                  <Text key={c.title} style={[styles.thText, { width: c.width }]}>
                    {c.title}
                  </Text>
                ))}
              </View>
              {recent.map((e, i) => (
                <View key={e.time + i} style={[styles.tr, i % 2 === 1 && styles.alt]} testID="passage-log-row">
                  {COLUMNS.map((c) => (
                    <Text key={c.title} style={[styles.td, { width: c.width }]}>
                      {c.value(e)}
                    </Text>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        )}
        <Text style={styles.note}>The 5 most recent entries, newest first. AWA: negative = port.</Text>
      </GroupBox>
    </View>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 13, color: '#333', lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  label: { fontSize: 14, color: '#333', fontWeight: '500' },
  input: { width: 70, borderWidth: 1, borderColor: '#CCC', borderRadius: 6, padding: 6, textAlign: 'right', backgroundColor: '#FFF' },
  small: { fontSize: 12, color: '#555', marginTop: 4 },
  warn: { fontSize: 12, color: '#E65100', marginTop: 4 },
  note: { fontSize: 11, color: '#777', marginTop: 8, fontStyle: 'italic' },
  button: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  disabled: { opacity: 0.45 },
  buttonText: { color: '#FFF', fontWeight: '600' },
  tr: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#EEE' },
  th: { backgroundColor: '#E8F0F8' },
  alt: { backgroundColor: '#FAFBFC' },
  thText: { fontSize: 12, fontWeight: '700', color: '#1F3A5F', paddingHorizontal: 4 },
  td: { fontSize: 12, color: '#333', paddingHorizontal: 4 },
});
