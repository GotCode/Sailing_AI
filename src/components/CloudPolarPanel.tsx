// Polar tab panel: save the current polar to the account, browse "My polars" and the public
// library, copy public polars, and choose which polar the app uses (gap G-06).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { PolarDiagram } from '../types/polar';
import { getSession, isCloudEnabled } from '../services/session';
import {
  CloudPolar,
  copyPublicPolar,
  deleteCloudPolar,
  listCloudPolars,
  savePolarToCloud,
  setActivePolar,
} from '../services/polarCloud';

interface Props {
  currentPolar: PolarDiagram;
  /** Called with the polar to use, or null for the factory Lagoon 440 polar */
  onUsePolar: (polar: PolarDiagram | null) => void;
}

export default function CloudPolarPanel({ currentPolar, onUsePolar }: Props) {
  const [mine, setMine] = useState<CloudPolar[]>([]);
  const [library, setLibrary] = useState<CloudPolar[]>([]);
  const [busy, setBusy] = useState(false);
  const [sharePublicly, setSharePublicly] = useState(false);
  const token = getSession()?.token;

  const refresh = useCallback(async () => {
    if (!token || !isCloudEnabled()) return;
    try {
      const result = await listCloudPolars(token);
      setMine(result.mine);
      setLibrary(result.library);
    } catch (e) {
      console.warn('Could not load cloud polars', e);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!token || !isCloudEnabled()) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Cloud Polars</Text>
        <Text style={styles.hint}>Sign in to a Sailing AI account to save polars and browse the public library.</Text>
      </View>
    );
  }

  const use = async (polar: PolarDiagram | null) => {
    await setActivePolar(polar);
    onUsePolar(polar);
    Alert.alert('Polar selected', polar ? `Using "${polar.name}" for speed predictions and route planning.` : 'Using the factory Lagoon 440 polar.');
  };

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (e) {
      Alert.alert(failure, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Cloud Polars</Text>
      <Text style={styles.hint}>In use: {currentPolar.name}</Text>

      <View style={styles.saveRow}>
        <Text style={styles.label}>Share publicly</Text>
        <Switch value={sharePublicly} onValueChange={setSharePublicly} />
        <TouchableOpacity
          style={[styles.button, busy && styles.disabled]}
          disabled={busy}
          onPress={() => run(() => savePolarToCloud(token, currentPolar, sharePublicly), 'Could not save polar')}
        >
          <Text style={styles.buttonText}>Save current to cloud</Text>
        </TouchableOpacity>
      </View>

      {busy && <ActivityIndicator color="#0066CC" />}

      <Text style={styles.subtitle}>My polars</Text>
      {mine.length === 0 ? <Text style={styles.hint}>None saved yet.</Text> : null}
      {mine.map((p) => (
        <View key={p.id} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {p.name}
            {p.isPublic ? ' 🌐' : ''}
          </Text>
          <TouchableOpacity onPress={() => use(p)}>
            <Text style={styles.link}>Use</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() =>
              Alert.alert('Delete polar?', `"${p.name}" will be removed from your account.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteCloudPolar(token, p.id), 'Could not delete polar') },
              ])
            }
          >
            <Text style={[styles.link, styles.danger]}>Delete</Text>
          </TouchableOpacity>
        </View>
      ))}

      <Text style={styles.subtitle}>Public library</Text>
      {library.length === 0 ? <Text style={styles.hint}>No public polars yet.</Text> : null}
      {library.map((p) => (
        <View key={p.id} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {p.name} · {p.boatModel}
          </Text>
          <TouchableOpacity onPress={() => use(p)}>
            <Text style={styles.link}>Use</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => run(() => copyPublicPolar(token, p.id), 'Could not copy polar')}>
            <Text style={styles.link}>Copy</Text>
          </TouchableOpacity>
        </View>
      ))}

      <TouchableOpacity style={styles.resetButton} onPress={() => use(null)}>
        <Text style={styles.link}>Use factory Lagoon 440 polar</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    marginVertical: 12,
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  title: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 4 },
  subtitle: { fontSize: 14, fontWeight: '600', color: '#333', marginTop: 14, marginBottom: 4 },
  hint: { fontSize: 13, color: '#666' },
  label: { fontSize: 13, color: '#333' },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EEE' },
  name: { flex: 1, fontSize: 14, color: '#333' },
  link: { color: '#0066CC', fontWeight: '600' },
  danger: { color: '#D32F2F' },
  button: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  buttonText: { color: '#FFF', fontWeight: '600' },
  disabled: { opacity: 0.6 },
  resetButton: { marginTop: 12, alignSelf: 'flex-start' },
});
