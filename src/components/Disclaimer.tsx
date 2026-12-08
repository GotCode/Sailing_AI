// Safety disclaimer UI: the full text (used in Settings → About) and the first-launch screen that
// must be accepted before the app is used.
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  DISCLAIMER_COPYRIGHT,
  DISCLAIMER_INTRO,
  DISCLAIMER_SECTIONS,
  DISCLAIMER_SHORT,
  DISCLAIMER_TITLE,
} from '../data/disclaimer';
import { acceptDisclaimer } from '../services/disclaimerStore';
import { reportError } from '../services/statusBus';

/** The full disclaimer text */
export function DisclaimerText({ showTitle = true }: { showTitle?: boolean }) {
  return (
    <View testID="disclaimer-text">
      {showTitle ? <Text style={styles.headline}>{DISCLAIMER_TITLE}</Text> : null}
      <Text style={styles.body}>{DISCLAIMER_INTRO}</Text>
      {DISCLAIMER_SECTIONS.map((s) => (
        <Text key={s.title} style={styles.body}>
          <Text style={styles.sectionTitle}>{s.title}. </Text>
          {s.text}
        </Text>
      ))}
    </View>
  );
}

/** Short disclaimer with a link to show the full text (Settings → About) */
export function DisclaimerSummary() {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.summary} testID="disclaimer-summary">
      <Text style={styles.headline}>{DISCLAIMER_TITLE}</Text>
      <Text style={styles.body}>{DISCLAIMER_SHORT}</Text>
      <TouchableOpacity onPress={() => setOpen(!open)} accessibilityLabel={open ? 'Hide full disclaimer' : 'Read full disclaimer'}>
        <Text style={styles.link}>{open ? 'Hide full disclaimer' : 'Read full disclaimer'}</Text>
      </TouchableOpacity>
      {open ? <DisclaimerText showTitle={false} /> : null}
    </View>
  );
}

/** First-launch screen: the app opens only after "I understand" */
export function DisclaimerScreen({ onAccepted }: { onAccepted: () => void }) {
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    try {
      await acceptDisclaimer();
    } catch (e) {
      // Still let the skipper in: they have read and accepted it; it will be asked again next time
      reportError('Disclaimer', e);
    }
    onAccepted();
  };
  return (
    <View style={styles.screen} testID="disclaimer-screen">
      <ScrollView contentContainerStyle={styles.card}>
        <Text style={styles.title}>Sailing AI — Disclaimer</Text>
        <DisclaimerText />
        <Text style={styles.copyright}>{DISCLAIMER_COPYRIGHT}</Text>
        <TouchableOpacity
          style={[styles.button, busy && styles.disabled]}
          onPress={accept}
          disabled={busy}
          accessibilityLabel="I understand and accept the disclaimer"
          testID="disclaimer-accept"
        >
          <Text style={styles.buttonText}>I understand</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#E8F0F8' },
  card: {
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
    backgroundColor: '#FFF',
    borderRadius: 10,
    padding: 20,
    marginVertical: 24,
  },
  title: { fontSize: 22, fontWeight: '700', color: '#1F3A5F', marginBottom: 12 },
  headline: { fontSize: 15, fontWeight: '700', color: '#B71C1C', marginBottom: 8 },
  sectionTitle: { fontWeight: '700', color: '#1F3A5F' },
  body: { fontSize: 13, color: '#333', lineHeight: 20, marginBottom: 8 },
  summary: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EEE' },
  link: { fontSize: 13, color: '#0066CC', fontWeight: '600', marginBottom: 8 },
  copyright: { fontSize: 12, color: '#666', marginTop: 4, marginBottom: 16 },
  button: { backgroundColor: '#0066CC', borderRadius: 8, paddingVertical: 12, paddingHorizontal: 32, alignSelf: 'center' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});
