// Inner tabs inside a window (bottom) tab: groups related controls of a screen (v3.0 #2).
// Compact chips in one row that wraps on narrow screens; the selected group is remembered
// while the app is open.
import React, { ReactNode, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';

export interface InnerTab {
  key: string;
  label: string;
  /** Small count or marker shown after the label (e.g. number of alerts) */
  badge?: string | number;
  render: () => ReactNode;
}

interface Props {
  tabs: InnerTab[];
  /** Selected tab when the screen opens */
  initialKey?: string;
  /** Controlled selection (optional) */
  selectedKey?: string;
  onSelect?: (key: string) => void;
  /** Content above the inner tab bar that stays visible on every inner tab */
  header?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Wrap the content in a ScrollView (default true) */
  scroll?: boolean;
  testID?: string;
}

export default function InnerTabs({ tabs, initialKey, selectedKey, onSelect, header, style, scroll = true, testID }: Props) {
  const [own, setOwn] = useState(initialKey ?? tabs[0]?.key);
  const current = selectedKey ?? own;
  const active = tabs.find((t) => t.key === current) ?? tabs[0];
  const select = (key: string) => {
    setOwn(key);
    onSelect?.(key);
  };

  const body = active ? active.render() : null;
  return (
    <View style={[styles.container, style]} testID={testID}>
      {header}
      <View style={styles.bar} accessibilityRole="tablist">
        {tabs.map((t) => {
          const selected = t.key === active?.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => select(t.key)}
              style={[styles.tab, selected && styles.tabSelected]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={t.label}
              testID={`inner-tab-${t.key}`}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]} numberOfLines={1}>
                {t.label}
                {t.badge !== undefined && t.badge !== '' && t.badge !== 0 ? ` (${t.badge})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {scroll ? (
        <ScrollView style={styles.content} contentContainerStyle={styles.contentInner} keyboardShouldPersistTaps="handled">
          {body}
        </ScrollView>
      ) : (
        <View style={styles.content}>{body}</View>
      )}
    </View>
  );
}

/** A titled box that groups related fields (e.g. "Passage settings") */
export function GroupBox({ title, children, style, right }: { title: string; children: ReactNode; style?: StyleProp<ViewStyle>; right?: ReactNode }) {
  return (
    <View style={[styles.group, style]}>
      <View style={styles.groupHeader}>
        <Text style={styles.groupTitle}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A row of compact buttons that wraps; buttons never take a whole line on their own */
export function ButtonRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.buttonRow, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#B0C4DE',
    backgroundColor: '#F4F8FC',
  },
  tabSelected: { backgroundColor: '#0066CC', borderColor: '#0066CC' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#0066CC' },
  tabTextSelected: { color: '#FFFFFF' },
  content: { flex: 1 },
  contentInner: { paddingBottom: 24 },
  group: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 12,
    marginTop: 12,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DCE3EA',
  },
  groupHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  groupTitle: { fontSize: 16, fontWeight: 'bold', color: '#1F3A5F' },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
