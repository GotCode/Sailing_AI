// Profile Screen for Sailing AI
// User account management and settings

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import SavedRoutesModal from '../components/SavedRoutesModal';
import { getWeatherMonitoringService } from '../services/weatherMonitoringService';
import { BackendError } from '../services/backendApi';

export default function ProfileScreen() {
  const { user, logout, isDemo } = useAuth();
  const [showRoutesModal, setShowRoutesModal] = useState(false);
  // How often the app reports its position to the server's weather monitoring agent.
  const [checkInInterval, setCheckInInterval] = useState('');
  const [savedCheckInInterval, setSavedCheckInInterval] = useState<number | null>(null);
  const [intervalLimits, setIntervalLimits] = useState({ min: 5, max: 360 });
  const [savingInterval, setSavingInterval] = useState(false);

  useEffect(() => {
    if (isDemo || !user) return;
    getWeatherMonitoringService()
      .getProfile()
      .then((profile) => {
        setSavedCheckInInterval(profile.settings.checkInIntervalMinutes);
        setCheckInInterval(String(profile.settings.checkInIntervalMinutes));
        const limits = profile.limits.checkInIntervalMinutes;
        if (limits) setIntervalLimits({ min: limits.min, max: limits.max });
      })
      .catch((error) => console.warn('Failed to load monitoring settings:', error?.message));
  }, [isDemo, user]);

  const saveCheckInInterval = async () => {
    const minutes = Number(checkInInterval);
    if (!Number.isInteger(minutes) || minutes < intervalLimits.min || minutes > intervalLimits.max) {
      Alert.alert(
        'Invalid Interval',
        `Enter a whole number of minutes from ${intervalLimits.min} to ${intervalLimits.max}.`
      );
      return;
    }
    setSavingInterval(true);
    try {
      const service = getWeatherMonitoringService();
      const profile = await service.saveProfile({ settings: { checkInIntervalMinutes: minutes } });
      setSavedCheckInInterval(profile.settings.checkInIntervalMinutes);
      // Apply the new interval to a running passage from the next check-in.
      if (service.isMonitoring()) await service.checkInNow();
      Alert.alert('Saved', `The app will report its position every ${minutes} minutes during monitoring.`);
    } catch (error) {
      Alert.alert('Could Not Save', error instanceof BackendError ? error.message : String(error));
    } finally {
      setSavingInterval(false);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Confirm Logout',
      'Are you sure you want to sign out?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              await logout();
            } catch (error) {
              Alert.alert('Error', 'Failed to logout. Please try again.');
            }
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.avatarContainer}>
          <Text style={styles.avatarText}>
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </Text>
        </View>
        <Text style={styles.userName}>{user?.name || 'User'}</Text>
        <Text style={styles.userEmail}>{user?.email || ''}</Text>
      </View>

      {/* Account Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Account Information</Text>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>User ID</Text>
          <Text style={styles.infoValue}>{user?.id || 'N/A'}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Email</Text>
          <Text style={styles.infoValue}>{user?.email || 'N/A'}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Name</Text>
          <Text style={styles.infoValue}>{user?.name || 'N/A'}</Text>
        </View>
      </View>

      {/* Weather Monitoring */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Weather Monitoring</Text>
        {isDemo ? (
          <Text style={styles.hintText}>
            Weather monitoring needs a registered account. Sign out and register to use it.
          </Text>
        ) : (
          <>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Position report interval (min)</Text>
              <TextInput
                style={styles.intervalInput}
                value={checkInInterval}
                onChangeText={(text) => setCheckInInterval(text.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                editable={!savingInterval}
                accessibilityLabel="Position report interval in minutes"
              />
            </View>
            <Text style={styles.hintText}>
              While monitoring, the app sends your position to the Sailing AI agent this often and gets the
              latest alerts. If reports stop for 3 intervals, the agent warns you. ({intervalLimits.min}–
              {intervalLimits.max} min)
            </Text>
            <TouchableOpacity
              style={[
                styles.saveButton,
                (savingInterval || String(savedCheckInInterval) === checkInInterval) && styles.saveButtonDisabled,
              ]}
              onPress={saveCheckInInterval}
              disabled={savingInterval || String(savedCheckInInterval) === checkInInterval}
              accessibilityLabel="Save position report interval"
            >
              <Text style={styles.saveButtonText}>{savingInterval ? 'Saving…' : 'Save Interval'}</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Saved Routes Button */}
      <View style={styles.section}>
        <TouchableOpacity
          style={styles.viewRoutesButton}
          onPress={() => setShowRoutesModal(true)}
          accessibilityLabel="View saved routes"
          title="View and manage your saved routes"
        >
          <Text style={styles.viewRoutesButtonText}>View Saved Routes</Text>
        </TouchableOpacity>
      </View>

      <SavedRoutesModal
        visible={showRoutesModal}
        onClose={() => setShowRoutesModal(false)}
        userId={user?.id}
      />

      {/* App Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Application</Text>

        <View style={styles.menuItem}>
          <Text style={styles.menuIcon}>⛵</Text>
          <View style={styles.menuTextContainer}>
            <Text style={styles.menuTitle}>Sailing AI</Text>
            <Text style={styles.menuSubtitle}>Lagoon 440 Navigation Assistant</Text>
          </View>
        </View>

        <View style={styles.menuItem}>
          <Text style={styles.menuIcon}>📱</Text>
          <View style={styles.menuTextContainer}>
            <Text style={styles.menuTitle}>Version</Text>
            <Text style={styles.menuSubtitle}>1.0.0</Text>
          </View>
        </View>
      </View>

      {/* Features Summary */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>AI Agent Features</Text>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>Real-time Sailing Recommendations</Text>
        </View>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>Automated Route Planning</Text>
        </View>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>AI Weather Monitoring & Alerts</Text>
        </View>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>Cloud Sync & Storage</Text>
        </View>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>GPX Import/Export</Text>
        </View>

        <View style={styles.featureItem}>
          <Text style={styles.featureIcon}>✓</Text>
          <Text style={styles.featureText}>Sailing Polar Configuration</Text>
        </View>
      </View>

      {/* Logout Button */}
      <View style={styles.section}>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutButtonText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Sail with ❤️ for sailors
        </Text>
        <Text style={styles.footerSubtext}>
          © 2025 Sailing AI. All rights reserved.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  header: {
    backgroundColor: '#0066CC',
    padding: 30,
    alignItems: 'center',
    paddingTop: 50,
  },
  avatarContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#004C99',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 15,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  avatarText: {
    fontSize: 36,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  userName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 5,
  },
  userEmail: {
    fontSize: 14,
    color: '#E3F2FD',
  },
  section: {
    backgroundColor: '#FFFFFF',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  infoLabel: {
    fontSize: 14,
    color: '#666',
  },
  infoValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  menuIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  menuTextContainer: {
    flex: 1,
  },
  menuTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  menuSubtitle: {
    fontSize: 12,
    color: '#666',
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  featureIcon: {
    fontSize: 16,
    color: '#4CAF50',
    marginRight: 12,
    fontWeight: 'bold',
  },
  featureText: {
    fontSize: 14,
    color: '#333',
  },
  logoutButton: {
    backgroundColor: '#FF5252',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
  },
  logoutButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  viewRoutesButton: {
    backgroundColor: '#0066CC',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
  },
  viewRoutesButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 16,
  },
  modalScroll: {
    maxHeight: 400,
  },
  closeModalButton: {
    backgroundColor: '#666',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  closeModalButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  emptyRoutesText: {
    fontSize: 13,
    color: '#999',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 12,
  },
  routeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  routeInfo: {
    flex: 1,
  },
  routeName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  routeMeta: {
    fontSize: 12,
    color: '#888',
  },
  deleteRouteButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFEBEE',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  deleteRouteText: {
    fontSize: 14,
    color: '#FF5252',
    fontWeight: 'bold',
  },
  footer: {
    padding: 30,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },
  footerSubtext: {
    fontSize: 12,
    color: '#999',
  },
  intervalInput: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    minWidth: 70,
    textAlign: 'right',
    fontSize: 14,
    backgroundColor: '#FFF',
  },
  hintText: {
    fontSize: 12,
    color: '#666',
    marginTop: 8,
    lineHeight: 16,
  },
  saveButton: {
    backgroundColor: '#0066CC',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 12,
  },
  saveButtonDisabled: {
    backgroundColor: '#9DB9D9',
  },
  saveButtonText: {
    color: '#FFF',
    fontWeight: '600',
  },
});
