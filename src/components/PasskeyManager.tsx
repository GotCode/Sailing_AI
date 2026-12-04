// Profile section: add, rename and remove the passkeys on the signed-in account.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { DEMO_MODE } from '../config/api';
import { deletePasskey, listPasskeys, registerPasskey, renamePasskey } from '../services/passkeyApi';
import { isPasskeyCancellation, isPasskeySupported } from '../services/passkeyClient';
import type { PasskeySummary } from '../services/passkeyTypes';

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString() : 'never';
}

export default function PasskeyManager() {
  const { token } = useAuth();
  const [supported, setSupported] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setPasskeys(await listPasskeys(token));
    } catch (e) {
      console.warn('Failed to load passkeys', e);
    }
  }, [token]);

  useEffect(() => {
    isPasskeySupported().then(setSupported);
    refresh();
  }, [refresh]);

  if (DEMO_MODE) {
    return (
      <View style={styles.section}>
        <Text style={styles.title}>Passkeys</Text>
        <Text style={styles.hint}>Passkeys are available when signed in to a Sailing AI account (demo mode is on).</Text>
      </View>
    );
  }

  const add = async () => {
    if (!token) return;
    setBusy(true);
    try {
      await registerPasskey(token, newName.trim() || undefined);
      setNewName('');
      await refresh();
      Alert.alert('Passkey added', 'You can now sign in with Face ID, Touch ID, fingerprint or your device PIN.');
    } catch (e) {
      if (!isPasskeyCancellation(e)) Alert.alert('Could not add passkey', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveName = async (id: string) => {
    if (!token || !editName.trim()) return;
    try {
      await renamePasskey(token, id, editName.trim());
      setEditingId(null);
      await refresh();
    } catch (e) {
      Alert.alert('Could not rename passkey', (e as Error).message);
    }
  };

  const remove = (p: PasskeySummary) => {
    Alert.alert(
      'Remove passkey?',
      `"${p.name}" will no longer be able to sign in. Remove the passkey from the device's password manager too.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await deletePasskey(token as string, p.id);
              await refresh();
            } catch (e) {
              Alert.alert('Could not remove passkey', (e as Error).message);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Passkeys</Text>
      <Text style={styles.hint}>
        Sign in without a password using Face ID, Touch ID, fingerprint or your device PIN. Passkeys can't be phished
        or reused if another site is breached.
      </Text>

      {passkeys.length === 0 ? (
        <Text style={styles.empty}>No passkeys yet.</Text>
      ) : (
        passkeys.map((p) => (
          <View key={p.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              {editingId === p.id ? (
                <TextInput
                  style={styles.input}
                  value={editName}
                  onChangeText={setEditName}
                  onSubmitEditing={() => saveName(p.id)}
                  maxLength={64}
                  autoFocus
                />
              ) : (
                <Text style={styles.name}>🔑 {p.name}</Text>
              )}
              <Text style={styles.meta}>
                Added {formatDate(p.createdAt)} · last used {formatDate(p.lastUsedAt)}
                {p.backedUp ? ' · synced' : ''}
              </Text>
            </View>
            {editingId === p.id ? (
              <TouchableOpacity onPress={() => saveName(p.id)} accessibilityRole="button">
                <Text style={styles.link}>Save</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => {
                  setEditingId(p.id);
                  setEditName(p.name);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.link}>Rename</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => remove(p)} accessibilityRole="button">
              <Text style={[styles.link, styles.danger]}>Remove</Text>
            </TouchableOpacity>
          </View>
        ))
      )}

      {supported ? (
        <View style={styles.addRow}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Name (e.g. My iPhone)"
            placeholderTextColor="#999"
            value={newName}
            onChangeText={setNewName}
            maxLength={64}
            editable={!busy}
          />
          <TouchableOpacity style={[styles.button, busy && styles.buttonDisabled]} onPress={add} disabled={busy}>
            {busy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.buttonText}>Add passkey</Text>}
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={styles.hint}>This device or browser can't create passkeys.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Matches ProfileScreen's section cards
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
  title: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 8 },
  hint: { fontSize: 13, color: '#666', marginBottom: 10 },
  empty: { fontSize: 14, color: '#999', marginVertical: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
    gap: 12,
  },
  name: { fontSize: 15, color: '#333', fontWeight: '600' },
  meta: { fontSize: 12, color: '#888', marginTop: 2 },
  link: { color: '#0066CC', fontWeight: '600' },
  danger: { color: '#D32F2F' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: '#333',
  },
  button: { backgroundColor: '#0066CC', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#FFF', fontWeight: '600' },
});
