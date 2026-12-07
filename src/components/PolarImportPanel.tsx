// Polar tab panel: import a polar from a CSV / text table or a JSON export, or start from the
// sample table (G-23). Works offline: the file is read and parsed on the device.
import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { PolarDiagram } from '../types/polar';
import { importPolarText, SAMPLE_POLAR_CSV } from '../utils/polarCsv';
import { readPickedText } from '../utils/pickedFile';
import { setActivePolar } from '../services/polarCloud';

interface Props {
  currentPolar: PolarDiagram;
  onUsePolar: (polar: PolarDiagram) => void;
}

export default function PolarImportPanel({ currentPolar, onUsePolar }: Props) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [sailConfig, setSailConfig] = useState('Main + Jib');

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/plain', 'application/json', 'text/tab-separated-values', '*/*'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      setText(await readPickedText(asset as any));
      if (!name) setName((asset.name ?? '').replace(/\.(csv|txt|json|pol|tsv)$/i, ''));
    } catch (e) {
      Alert.alert('Could not read the file', (e as Error).message);
    }
  };

  const importNow = async () => {
    if (!text.trim()) {
      Alert.alert('Nothing to import', 'Choose a file, paste a table, or start from the sample.');
      return;
    }
    try {
      const { polar, points, warnings } = importPolarText(text, { name: name || undefined, sailConfig, base: currentPolar });
      await setActivePolar(polar);
      onUsePolar(polar);
      const curves = polar.polarData.reduce((n, pd) => n + pd.curves.length, 0);
      Alert.alert(
        'Polar imported',
        `"${polar.name}": ${points} points, ${curves} wind speed${curves === 1 ? '' : 's'}. It is now used for speed predictions and route planning.` +
          (warnings.length > 0 ? `\n\n${warnings.length} note(s):\n• ${warnings.slice(0, 5).join('\n• ')}` : '')
      );
    } catch (e) {
      Alert.alert('Import failed', (e as Error).message);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Import Polar (CSV / JSON)</Text>
      <Text style={styles.hint}>
        A table of boat speeds: true wind angle rows × true wind speed columns (or TWS, TWA, Speed per row). Comma,
        semicolon or tab separated. JSON files exported from this app work too.
      </Text>
      <View style={styles.row}>
        <TouchableOpacity style={styles.button} onPress={pickFile} accessibilityLabel="Choose polar file">
          <Text style={styles.buttonText}>Choose file…</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondary}
          onPress={() => {
            setText(SAMPLE_POLAR_CSV);
            if (!name) setName('My boat');
          }}
          accessibilityLabel="Start from the sample polar table"
        >
          <Text style={styles.secondaryText}>Start from sample</Text>
        </TouchableOpacity>
      </View>
      <TextInput
        style={[styles.input, styles.table]}
        multiline
        value={text}
        onChangeText={setText}
        placeholder={'TWA,6,8,10,12\n45,4.6,5.6,6.3,6.8\n90,6.0,7.2,8.1,8.7'}
        placeholderTextColor="#999"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <View style={styles.row}>
        <TextInput style={[styles.input, styles.flex]} value={name} onChangeText={setName} placeholder="Polar name" placeholderTextColor="#999" />
        <TextInput
          style={[styles.input, styles.flex]}
          value={sailConfig}
          onChangeText={setSailConfig}
          placeholder="Sail configuration"
          placeholderTextColor="#999"
        />
      </View>
      <TouchableOpacity style={[styles.button, styles.importButton]} onPress={importNow} accessibilityLabel="Import polar and use it">
        <Text style={styles.buttonText}>Import and use for planning</Text>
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
  hint: { fontSize: 13, color: '#666', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  input: { borderWidth: 1, borderColor: '#CCC', borderRadius: 6, padding: 8, fontSize: 13, color: '#333', backgroundColor: '#FAFAFA' },
  table: { minHeight: 120, marginTop: 8, fontFamily: 'monospace', textAlignVertical: 'top' },
  flex: { flex: 1, minWidth: 140 },
  button: { backgroundColor: '#0066CC', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  buttonText: { color: '#FFF', fontWeight: '600', textAlign: 'center' },
  secondary: { borderColor: '#0066CC', borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  secondaryText: { color: '#0066CC', fontWeight: '600' },
  importButton: { marginTop: 12 },
});
