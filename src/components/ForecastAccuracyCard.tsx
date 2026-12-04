// Shows how accurate past forecasts were, compared with the conditions actually sailed
// (backend /weather/accuracy, fed by the monitoring agent's weather history - gap G-07).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { fetchForecastAccuracy, ForecastAccuracy } from '../services/weatherHistorySync';
import { isCloudEnabled } from '../services/session';

export default function ForecastAccuracyCard() {
  const [summary, setSummary] = useState<ForecastAccuracy | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isCloudEnabled()) return;
    setLoading(true);
    setError(null);
    try {
      setSummary(await fetchForecastAccuracy());
    } catch (e) {
      setError('Forecast accuracy is unavailable offline.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!isCloudEnabled()) return null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Forecast Accuracy</Text>
        <TouchableOpacity onPress={refresh} accessibilityRole="button" accessibilityLabel="Refresh forecast accuracy">
          <Text style={styles.link}>Refresh</Text>
        </TouchableOpacity>
      </View>
      {loading ? (
        <ActivityIndicator color="#0066CC" />
      ) : error ? (
        <Text style={styles.hint}>{error}</Text>
      ) : !summary || summary.sampleSize === 0 ? (
        <Text style={styles.hint}>
          No comparisons yet. While monitoring is on, each forecast is saved and compared with the wind you actually
          sail in.
        </Text>
      ) : (
        <View style={styles.row}>
          <Stat label="Wind speed error" value={`±${summary.averageWindSpeedError.toFixed(1)} kts`} />
          <Stat label="Wind direction error" value={`±${Math.round(summary.averageWindDirectionError)}°`} />
          <Stat label="Samples" value={String(summary.sampleSize)} />
        </View>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    margin: 16,
    marginTop: 0,
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 16, fontWeight: 'bold', color: '#333' },
  link: { color: '#0066CC', fontWeight: '600' },
  hint: { fontSize: 13, color: '#666' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { alignItems: 'center', flex: 1 },
  value: { fontSize: 18, fontWeight: 'bold', color: '#0066CC' },
  label: { fontSize: 11, color: '#666', marginTop: 2, textAlign: 'center' },
});
