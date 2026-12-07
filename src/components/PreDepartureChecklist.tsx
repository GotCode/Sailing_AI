// Pre-departure safety checklist (G-26): tick items; critical items left open are highlighted.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChecklistItem } from '../types/sailing';
import { checklistStatus } from '../utils/preDepartureChecklist';

interface Props {
  items: ChecklistItem[];
  onToggle: (id: string) => void;
}

export default function PreDepartureChecklist({ items, onToggle }: Props) {
  const status = checklistStatus(items);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Pre-departure Checklist</Text>
      <Text style={[styles.status, status.ready ? styles.ok : styles.warn]}>
        {status.done}/{status.total} done
        {status.ready ? ' · all critical items done' : ` · ${status.missingCritical.length} critical item(s) open`}
      </Text>
      {items.map((item) => (
        <TouchableOpacity
          key={item.id}
          style={styles.row}
          onPress={() => onToggle(item.id)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.done }}
          accessibilityLabel={item.label}
        >
          <Text style={[styles.box, item.done && styles.boxDone]}>{item.done ? '✓' : ''}</Text>
          <Text style={[styles.label, item.done && styles.labelDone]}>
            {item.label}
            {item.critical && !item.done ? <Text style={styles.critical}> · critical</Text> : null}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 8, padding: 12, marginTop: 12, borderWidth: 1, borderColor: '#E0E0E0' },
  title: { fontSize: 15, fontWeight: 'bold', color: '#333' },
  status: { fontSize: 12, marginTop: 2, marginBottom: 6 },
  ok: { color: '#2E7D32' },
  warn: { color: '#E65100' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, gap: 8 },
  box: {
    width: 20,
    height: 20,
    borderWidth: 1.5,
    borderColor: '#0066CC',
    borderRadius: 4,
    textAlign: 'center',
    lineHeight: 18,
    color: '#FFF',
    fontWeight: 'bold',
    overflow: 'hidden',
  },
  boxDone: { backgroundColor: '#0066CC' },
  label: { flex: 1, fontSize: 13, color: '#333' },
  labelDone: { color: '#777' },
  critical: { color: '#D32F2F', fontWeight: '600' },
});
