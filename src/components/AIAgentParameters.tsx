// Sailing AI Agent Parameters (moved from the Weather Monitor to the Settings tab, v3.0 #12)
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GroupBox } from './InnerTabs';

const PARAMS: [string, string][] = [
  ['AI Intelligence Level', 'Advanced Machine Learning'],
  ['Weather Prediction Model', 'Neural Network Ensemble'],
  ['Alert Sensitivity', 'Context-Aware Adaptive'],
  ['Learning Capability', 'Continuous Route-Based'],
];

export default function AIAgentParameters() {
  return (
    <GroupBox title="Sailing AI Agent Parameters">
      {PARAMS.map(([label, value]) => (
        <View key={label} style={styles.row}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value}>{value}</Text>
        </View>
      ))}
      <Text style={styles.description}>
        The AI agent continuously learns from your sailing patterns and weather conditions to provide increasingly accurate
        predictions and more relevant alerts. Monitoring thresholds and Passage Auto Logging are set on the Monitor Agent tab.
      </Text>
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
    gap: 12,
  },
  label: { fontSize: 14, color: '#333', fontWeight: '500', flexShrink: 1 },
  value: { fontSize: 14, color: '#0066CC', fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  description: { fontSize: 12, color: '#666', marginTop: 10, lineHeight: 18 },
});
