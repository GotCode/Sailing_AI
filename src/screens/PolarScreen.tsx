import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LAGOON_440_POLAR } from '../data/lagoon440Polar';
import { PolarDiagram } from '../types/polar';
import PolarChart from '../components/PolarChart';
import ErrorPanel from '../components/ErrorPanel';
import CloudPolarPanel from '../components/CloudPolarPanel';
import PolarImportPanel from '../components/PolarImportPanel';
import { getActivePolar } from '../services/polarCloud';
import InnerTabs from '../components/InnerTabs';
import CatamaranSailView from '../components/CatamaranSailView';
import { recommendSailConfiguration } from '../utils/sailingCalculations';
import { SailingMode } from '../types/sailing';

const PolarScreen: React.FC = () => {
  const [currentPolar, setCurrentPolar] = useState<PolarDiagram>(LAGOON_440_POLAR);
  const [windSpeed, setWindSpeed] = useState<string>('12');
  const [currentTWA, setCurrentTWA] = useState<string>('90');
  const [currentSpeed, setCurrentSpeed] = useState<string>('8.0');
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  // Engine activation threshold (default 3 knots)
  const [engineThreshold, setEngineThreshold] = useState<number>(3);

  const windSpeedNum = parseFloat(windSpeed) || 12;
  const twaNum = parseFloat(currentTWA) || 90;
  const speedNum = parseFloat(currentSpeed) || 0;
  // Sails recommended for the wind entered on the Polar Diagram tab (shown on the 3D sail plan)
  const recommendedSails = recommendSailConfiguration(windSpeedNum, twaNum, SailingMode.MIXED, currentPolar);

  // Load engine threshold and the selected polar on mount
  useEffect(() => {
    loadEngineThreshold();
    getActivePolar().then((polar) => {
      if (polar) setCurrentPolar(polar);
    });
  }, []);

  const loadEngineThreshold = async () => {
    try {
      const stored = await AsyncStorage.getItem('engineWindThreshold');
      if (stored) {
        setEngineThreshold(parseFloat(stored) || 3);
      }
    } catch (err) {
      console.error('Failed to load engine threshold:', err);
    }
  };

  const saveEngineThreshold = async (value: number) => {
    try {
      await AsyncStorage.setItem('engineWindThreshold', value.toString());
      setEngineThreshold(value);
      Alert.alert('Saved', `Engine activation threshold set to ${value} knots`);
    } catch (err) {
      Alert.alert('Error', 'Failed to save engine threshold');
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.screenTitle}>Sailing Polar Configuration</Text>
      <InnerTabs
        tabs={[
          {
            key: 'polar',
            label: 'Polar Diagram',
            render: () => (
              <View style={styles.scrollContent}>
        {/* Control Panel */}
        <View style={styles.controlPanel}>
          <Text style={styles.panelTitle}>Wind & Speed Controls</Text>
          <Text style={styles.engineDescription}>
            Adjust wind speed and true wind angle to see how your boat performs under different conditions. The polar diagram updates in real time to show expected boat speed, optimal VMG angles, and recommended sail configurations.
          </Text>

          <View style={styles.inputRow}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Wind Speed (kts)</Text>
              <TextInput
                style={styles.input}
                value={windSpeed}
                onChangeText={setWindSpeed}
                keyboardType="numeric"
                placeholder="12"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Current TWA (°)</Text>
              <TextInput
                style={styles.input}
                value={currentTWA}
                onChangeText={setCurrentTWA}
                keyboardType="numeric"
                placeholder="90"
              />
            </View>
          </View>

          <View style={styles.inputRow}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Current Speed (kts)</Text>
              <TextInput
                style={styles.input}
                value={currentSpeed}
                onChangeText={setCurrentSpeed}
                keyboardType="numeric"
                placeholder="8.0"
              />
            </View>
            <View style={styles.inputGroup}>
              <TouchableOpacity
                style={styles.detailsButton}
                onPress={() => setShowDetails(true)}
              >
                <Text style={styles.buttonText}>View Details</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Polar Chart */}
        <PolarChart
          polar={currentPolar}
          windSpeed={windSpeedNum}
          currentTWA={twaNum}
          currentSpeed={speedNum}
        />

        {/* Quick Reference */}
        <View style={styles.quickRef}>
          <Text style={styles.quickRefTitle}>Quick Reference</Text>
          <View style={styles.quickRefItem}>
            <Text style={styles.quickRefLabel}>Best VMG Upwind:</Text>
            <Text style={styles.quickRefValue}>~45-52° TWA</Text>
          </View>
          <View style={styles.quickRefItem}>
            <Text style={styles.quickRefLabel}>Best VMG Downwind:</Text>
            <Text style={styles.quickRefValue}>~135-150° TWA</Text>
          </View>
          <View style={styles.quickRefItem}>
            <Text style={styles.quickRefLabel}>Max Speed:</Text>
            <Text style={styles.quickRefValue}>Reaching 90-120° TWA</Text>
          </View>
        </View>

              </View>
            ),
          },
          {
            key: 'sails',
            label: 'Sail Plans (3D)',
            render: () => (
              <View style={styles.scrollContent}>
                <CatamaranSailView recommended={recommendedSails.configuration} windSpeed={windSpeedNum} twa={twaNum} />
              </View>
            ),
          },
          {
            key: 'engine',
            label: 'Engine',
            render: () => (
              <View style={styles.scrollContent}>
        {/* Engine Activation Settings */}
        <View style={styles.enginePanel}>
          <Text style={styles.panelTitle}>Wind Threshold To Run Engine</Text>
          <Text style={styles.engineDescription}>
            Use engine when wind speed falls below the threshold. Adjust the value as needed.
          </Text>
          <View style={styles.engineInputRow}>
            <Text style={styles.label}>Use Engine when Wind Speed &lt; (knots)</Text>
            <View style={styles.engineInputContainer}>
              <TouchableOpacity
                style={styles.counterButton}
                onPress={() => {
                  const newVal = Math.max(0, engineThreshold - 1);
                  setEngineThreshold(newVal);
                }}
              >
                <Text style={styles.counterButtonText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.counterValue}>{engineThreshold}</Text>
              <TouchableOpacity
                style={styles.counterButton}
                onPress={() => {
                  const newVal = Math.min(20, engineThreshold + 1);
                  setEngineThreshold(newVal);
                }}
              >
                <Text style={styles.counterButtonText}>+</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveThresholdButton}
                onPress={() => saveEngineThreshold(engineThreshold)}
              >
                <Text style={styles.saveButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.engineNote}>
              Default: 3 knots. Engine will activate when wind speed is below this value.
            </Text>
          </View>
        </View>

              </View>
            ),
          },
          {
            key: 'library',
            label: 'Import & Library',
            render: () => (
              <View style={styles.scrollContent}>
        {/* Import a polar from a CSV / text table or JSON, or start from the sample (G-23) */}
        <PolarImportPanel currentPolar={currentPolar} onUsePolar={setCurrentPolar} />

        {/* Cloud polar library: save / browse / copy / choose the polar in use */}
        <CloudPolarPanel
          currentPolar={currentPolar}
          onUsePolar={(polar) => setCurrentPolar(polar ?? LAGOON_440_POLAR)}
        />

              </View>
            ),
          },
          {
            key: 'about',
            label: 'About Polars',
            render: () => (
              <View style={styles.scrollContent}>
        {/* Info Box - Moved to top */}
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>About Polar Diagrams</Text>
          <Text style={styles.infoText}>
            A polar diagram shows your boat's theoretical speed at different wind angles and wind
            speeds. Use it to:
          </Text>
          <Text style={styles.infoText}>• Find optimal sailing angles</Text>
          <Text style={styles.infoText}>• Compare your actual speed vs. target</Text>
          <Text style={styles.infoText}>• Choose the best sail configuration</Text>
          <Text style={styles.infoText}>• Calculate VMG (Velocity Made Good)</Text>
        </View>

              </View>
            ),
          },
        ]}
      />

      {/* Details Modal */}
      <Modal
        visible={showDetails}
        animationType="slide"
        onRequestClose={() => setShowDetails(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Sailing Polar Details</Text>
            <TouchableOpacity onPress={() => setShowDetails(false)}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>
          <ScrollView>
            <PolarChart
              polar={currentPolar}
              windSpeed={windSpeedNum}
              currentTWA={twaNum}
              currentSpeed={speedNum}
            />
          </ScrollView>
        </View>
      </Modal>

      {/* Error Panel */}
      <ErrorPanel error={error} onDismiss={() => setError(null)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
    paddingVertical: 16,
    backgroundColor: '#F5F5F5',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  enginePanel: {
    backgroundColor: '#FFF3E0',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  engineDescription: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
    lineHeight: 18,
  },
  engineInputRow: {
    marginBottom: 8,
  },
  engineInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  engineInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 4,
    padding: 10,
    fontSize: 14,
    backgroundColor: '#FFFFFF',
  },
  counterButton: {
    width: 40,
    height: 40,
    backgroundColor: '#FF9800',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  counterValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    minWidth: 50,
    textAlign: 'center',
  },
  saveThresholdButton: {
    backgroundColor: '#FF9800',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 4,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  engineNote: {
    fontSize: 11,
    color: '#999',
    fontStyle: 'italic',
  },
  controlPanel: {
    backgroundColor: '#F5F5F5',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
  },
  panelTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  inputRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  inputGroup: {
    flex: 1,
    marginHorizontal: 4,
  },
  label: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 4,
    padding: 10,
    fontSize: 14,
    backgroundColor: '#FFFFFF',
  },
  detailsButton: {
    backgroundColor: '#0066CC',
    padding: 12,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  quickRef: {
    backgroundColor: '#E3F2FD',
    padding: 16,
    borderRadius: 8,
    marginTop: 16,
  },
  quickRefTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0066CC',
    marginBottom: 12,
  },
  quickRefItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  quickRefLabel: {
    fontSize: 14,
    color: '#666',
  },
  quickRefValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0066CC',
  },
  infoBox: {
    backgroundColor: '#FFFDE7',
    padding: 16,
    borderRadius: 8,
    marginTop: 16,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#F57C00',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
    lineHeight: 20,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#0066CC',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  closeButton: {
    fontSize: 24,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
});

export default PolarScreen;
