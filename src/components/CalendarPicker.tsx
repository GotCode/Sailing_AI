// Calendar picker (v3.1.4): pops up over the screen with a month calendar. ◀ ▶ change the
// month, tap a day to pick it. Days before `minDate` are greyed out and cannot be picked.
// Plain React Native: no extra package, works offline and on every platform.
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { addMonths, compareYmd, MONTH_NAMES, monthGrid, todayYmd, Ymd, WEEKDAYS } from '../utils/calendar';

interface Props {
  visible: boolean;
  title: string;
  /** The day shown as picked (and the month opened) */
  value: Ymd | null;
  /** The first day that can be picked */
  minDate?: Ymd | null;
  onPick: (day: Ymd) => void;
  onClose: () => void;
}

export default function CalendarPicker({ visible, title, value, minDate, onPick, onClose }: Props) {
  const today = todayYmd();
  const start = value ?? minDate ?? today;
  const [shown, setShown] = useState({ year: start.year, month: start.month });
  // Open on the picked day's month each time
  useEffect(() => {
    if (visible) setShown({ year: start.year, month: start.month });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const prev = addMonths(shown.year, shown.month, -1);
  const canPrev = !minDate || compareYmd({ ...prev, day: 31 }, minDate) >= 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close the calendar">
        <Pressable style={styles.card} onPress={() => {}} testID="calendar-picker">
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close the calendar">
              <Text style={styles.close}>✕</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.monthRow}>
            <TouchableOpacity
              style={[styles.nav, !canPrev && styles.navOff]}
              onPress={() => canPrev && setShown(prev)}
              disabled={!canPrev}
              accessibilityLabel="Previous month"
            >
              <Text style={styles.navText}>◀</Text>
            </TouchableOpacity>
            <Text style={styles.month} testID="calendar-month">
              {MONTH_NAMES[shown.month - 1]} {shown.year}
            </Text>
            <TouchableOpacity style={styles.nav} onPress={() => setShown(addMonths(shown.year, shown.month, 1))} accessibilityLabel="Next month">
              <Text style={styles.navText}>▶</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.week}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={styles.weekday}>
                {w}
              </Text>
            ))}
          </View>
          {monthGrid(shown.year, shown.month).map((week, i) => (
            <View key={i} style={styles.week}>
              {week.map((d, j) => {
                if (d === null) return <View key={j} style={styles.cell} />;
                const day = { ...shown, day: d };
                const off = !!minDate && compareYmd(day, minDate) < 0;
                const picked = !!value && compareYmd(day, value) === 0;
                const isToday = compareYmd(day, today) === 0;
                return (
                  <TouchableOpacity
                    key={j}
                    style={[styles.cell, isToday && styles.today, picked && styles.picked]}
                    onPress={() => !off && onPick(day)}
                    disabled={off}
                    accessibilityRole="button"
                    accessibilityLabel={`${d} ${MONTH_NAMES[shown.month - 1]} ${shown.year}`}
                    accessibilityState={{ disabled: off, selected: picked }}
                  >
                    <Text style={[styles.dayText, off && styles.dayOff, picked && styles.pickedText]}>{d}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
          <TouchableOpacity
            style={styles.todayButton}
            onPress={() => setShown({ year: today.year, month: today.month })}
            accessibilityLabel="Show this month"
          >
            <Text style={styles.todayButtonText}>Today</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { backgroundColor: '#FFF', borderRadius: 12, padding: 14, width: '100%', maxWidth: 340 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: 'bold', color: '#1F3A5F' },
  close: { fontSize: 20, color: '#666', paddingHorizontal: 4 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  nav: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#0066CC', alignItems: 'center', justifyContent: 'center' },
  navOff: { opacity: 0.3 },
  navText: { color: '#FFF', fontSize: 14 },
  month: { fontSize: 16, fontWeight: '700', color: '#222' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: '#777', paddingVertical: 4 },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 20, margin: 1 },
  today: { borderWidth: 1, borderColor: '#0066CC' },
  picked: { backgroundColor: '#0066CC' },
  dayText: { fontSize: 14, color: '#222' },
  dayOff: { color: '#C8C8C8' },
  pickedText: { color: '#FFF', fontWeight: 'bold' },
  todayButton: { alignSelf: 'center', marginTop: 8, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 6, backgroundColor: '#E3F2FD' },
  todayButtonText: { color: '#0066CC', fontWeight: '600' },
});
