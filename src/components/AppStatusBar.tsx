// Status bar at the bottom of the app, above the window tabs (v3.0 #6): shows the latest
// status message and reports every error. Tap it to see all recent errors with details.
import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { clearErrors, StatusEntry, subscribeStatus } from '../services/statusBus';

const COLORS: Record<StatusEntry['level'], { bg: string; fg: string; icon: string }> = {
  info: { bg: '#ECEFF1', fg: '#37474F', icon: 'ℹ️' },
  success: { bg: '#E8F5E9', fg: '#1B5E20', icon: '✅' },
  warning: { bg: '#FFF8E1', fg: '#7A4F01', icon: '⚠️' },
  error: { bg: '#FFEBEE', fg: '#B71C1C', icon: '⛔' },
};

const time = (d: Date) => d.toISOString().slice(11, 19) + ' UTC';

export default function AppStatusBar() {
  const [latest, setLatest] = useState<StatusEntry | null>(null);
  const [errors, setErrors] = useState<StatusEntry[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(
    () =>
      subscribeStatus((l, e) => {
        setLatest(l);
        setErrors(e);
      }),
    []
  );

  const level = latest?.level ?? 'info';
  const c = COLORS[level];
  return (
    <>
      <TouchableOpacity
        style={[styles.bar, { backgroundColor: c.bg }]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Status: ${latest ? latest.message : 'Ready'}. ${errors.length} errors. Tap for details.`}
        testID="app-status-bar"
      >
        <Text style={[styles.text, { color: c.fg }]} numberOfLines={1}>
          {latest ? `${c.icon} ${latest.source}: ${latest.message}` : 'Ready'}
        </Text>
        {errors.length > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{errors.length} error{errors.length === 1 ? '' : 's'}</Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Status and errors</Text>
              <TouchableOpacity onPress={() => setOpen(false)} accessibilityLabel="Close">
                <Text style={styles.close}>✕</Text>
              </TouchableOpacity>
            </View>
            {latest ? (
              <View style={[styles.entry, { backgroundColor: COLORS[latest.level].bg }]}>
                <Text style={styles.entryHead}>
                  Latest · {time(latest.time)} · {latest.source}
                </Text>
                <Text style={styles.entryMsg}>{latest.message}</Text>
                {latest.detail ? <Text style={styles.entryDetail}>{latest.detail}</Text> : null}
              </View>
            ) : null}
            <Text style={styles.listTitle}>Errors ({errors.length})</Text>
            <ScrollView style={styles.list}>
              {errors.length === 0 ? <Text style={styles.none}>No errors.</Text> : null}
              {errors.map((e) => (
                <View key={e.id} style={[styles.entry, { backgroundColor: COLORS.error.bg }]}>
                  <Text style={styles.entryHead}>
                    {time(e.time)} · {e.source}
                  </Text>
                  <Text style={styles.entryMsg}>{e.message}</Text>
                  {e.detail ? <Text style={styles.entryDetail}>{e.detail}</Text> : null}
                </View>
              ))}
            </ScrollView>
            <View style={styles.actions}>
              {errors.length > 0 ? (
                <TouchableOpacity style={styles.secondary} onPress={clearErrors} accessibilityLabel="Clear errors">
                  <Text style={styles.secondaryText}>Clear errors</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.primary} onPress={() => setOpen(false)}>
                <Text style={styles.primaryText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#CFD8DC',
    minHeight: 30,
  },
  text: { flex: 1, fontSize: 12, fontWeight: '500' },
  badge: { backgroundColor: '#C62828', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 8 },
  badgeText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { backgroundColor: '#FFF', borderRadius: 10, padding: 16, width: '100%', maxWidth: 640, maxHeight: '90%' },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  sheetTitle: { fontSize: 18, fontWeight: 'bold', color: '#222' },
  close: { fontSize: 20, color: '#555', paddingHorizontal: 6 },
  listTitle: { fontSize: 14, fontWeight: '700', color: '#333', marginTop: 8, marginBottom: 4 },
  list: { maxHeight: 420 },
  none: { color: '#666', fontStyle: 'italic', paddingVertical: 6 },
  entry: { borderRadius: 6, padding: 10, marginBottom: 8 },
  entryHead: { fontSize: 11, color: '#555', marginBottom: 2 },
  entryMsg: { fontSize: 14, fontWeight: '600', color: '#222' },
  entryDetail: { fontSize: 12, color: '#333', marginTop: 6, lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  primary: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 16, paddingVertical: 8 },
  primaryText: { color: '#FFF', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#C62828', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 7 },
  secondaryText: { color: '#C62828', fontWeight: '600' },
});
