// Compare Routes (v3.1 #10): pick two passages made with "Auto Create Passage Route" (each named
// after its forecast: NOAA GRIB, Windy or Open-Meteo, and the date) and see a table of the
// differences. Kept on the device, so it works off-grid.
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Route } from '../types/sailing';
import { subscribePlannedPassages } from '../services/plannedPassages';
import { compareRoutes, routeFacts } from '../utils/routeComparison';
import { formatUtc } from '../utils/sun';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function CompareRoutesModal({ visible, onClose }: Props) {
  const [routes, setRoutes] = useState<Route[]>([]);
  const [aId, setAId] = useState<string | null>(null);
  const [bId, setBId] = useState<string | null>(null);

  useEffect(() => subscribePlannedPassages(setRoutes), []);
  // Default: the two newest
  useEffect(() => {
    if (!routes.length) return;
    if (!aId || !routes.some((r) => r.id === aId)) setAId(routes[1]?.id ?? routes[0].id);
    if (!bId || !routes.some((r) => r.id === bId)) setBId(routes[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes]);

  const a = routes.find((r) => r.id === aId) ?? null;
  const b = routes.find((r) => r.id === bId) ?? null;
  const rows = useMemo(() => (a && b && a.id !== b.id ? compareRoutes(a, b) : []), [a, b]);

  const picker = (which: 'A' | 'B', selected: string | null, set: (id: string) => void) => (
    <View style={styles.pickCol}>
      <Text style={styles.pickTitle}>Route {which}</Text>
      {routes.map((r) => {
        const f = routeFacts(r);
        const on = r.id === selected;
        return (
          <TouchableOpacity
            key={r.id}
            style={[styles.pick, on && styles.pickOn]}
            onPress={() => set(r.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`Route ${which}: ${f.label}`}
          >
            <Text style={[styles.pickText, on && styles.pickTextOn]} numberOfLines={2}>
              {f.label}
            </Text>
            <Text style={[styles.pickSub, on && styles.pickTextOn]}>
              {f.departure ? `Depart ${formatUtc(f.departure)}` : ''}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      <View style={styles.container} testID="compare-routes-modal">
        <View style={styles.header}>
          <Text style={styles.title}>Compare Routes</Text>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close Compare Routes">
            <Text style={styles.close}>✕</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {routes.length < 2 ? (
            <Text style={styles.help}>
              Create two passage routes to compare them: on the Plan tab, fetch the weather and tap "Auto Create Passage
              Route", then change the Weather Source (Online or GRIB — for example a NOAA GRIB) and create it again. Each
              route is named after its forecast and date.
            </Text>
          ) : (
            <>
              <View style={styles.pickers}>
                {picker('A', aId, setAId)}
                {picker('B', bId, setBId)}
              </View>
              {a && b && a.id === b.id ? <Text style={styles.help}>Pick two different routes.</Text> : null}
              {rows.length ? (
                <ScrollView horizontal>
                  <View style={styles.table} testID="compare-routes-table">
                    <View style={[styles.tr, styles.th]}>
                      <Text style={[styles.cell, styles.labelCol, styles.thText]}> </Text>
                      <Text style={[styles.cell, styles.valCol, styles.thText]}>Route A</Text>
                      <Text style={[styles.cell, styles.valCol, styles.thText]}>Route B</Text>
                      <Text style={[styles.cell, styles.diffCol, styles.thText]}>Difference (B − A)</Text>
                    </View>
                    {rows.map((r) => (
                      <View key={r.label} style={[styles.tr, r.differs && styles.differs]} testID="compare-row">
                        <Text style={[styles.cell, styles.labelCol, styles.rowLabel]}>{r.label}</Text>
                        <Text style={[styles.cell, styles.valCol]}>{r.a}</Text>
                        <Text style={[styles.cell, styles.valCol]}>{r.b}</Text>
                        <Text style={[styles.cell, styles.diffCol, styles.diffText]}>{r.difference || (r.differs ? 'differs' : 'same')}</Text>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              ) : null}
              <Text style={styles.note}>Highlighted rows differ. Times are UTC. The last {routes.length} created routes are kept on this device.</Text>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F7FA' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: '#0066CC' },
  title: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  close: { color: '#FFF', fontSize: 22, paddingHorizontal: 8 },
  body: { padding: 12 },
  help: { fontSize: 13, color: '#555', lineHeight: 19 },
  pickers: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  pickCol: { flex: 1, minWidth: 260 },
  pickTitle: { fontSize: 14, fontWeight: '700', color: '#1F3A5F', marginBottom: 4 },
  pick: { borderWidth: 1, borderColor: '#C7D6E6', borderRadius: 6, padding: 8, marginBottom: 4, backgroundColor: '#FFF' },
  pickOn: { backgroundColor: '#0066CC', borderColor: '#0066CC' },
  pickText: { fontSize: 13, color: '#222', fontWeight: '600' },
  pickSub: { fontSize: 11, color: '#666' },
  pickTextOn: { color: '#FFF' },
  table: { marginTop: 12, backgroundColor: '#FFF', borderRadius: 6, borderWidth: 1, borderColor: '#DDE6EF' },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#EEF2F6' },
  th: { backgroundColor: '#E8F0F8' },
  thText: { fontWeight: '700', color: '#1F3A5F' },
  differs: { backgroundColor: '#FFF8E1' },
  cell: { paddingVertical: 6, paddingHorizontal: 8, fontSize: 12, color: '#333' },
  labelCol: { width: 150 },
  valCol: { width: 210 },
  diffCol: { width: 130 },
  rowLabel: { fontWeight: '600' },
  diffText: { color: '#E65100', fontWeight: '600' },
  note: { fontSize: 11, color: '#777', marginTop: 8, fontStyle: 'italic' },
});
