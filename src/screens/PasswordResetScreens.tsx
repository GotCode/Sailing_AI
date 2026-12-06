// Forgot password and Reset password screens.
//
// Forgot: enter the account email; the server emails a link and a code (same reply for every
// address, so nobody can find out which emails have accounts). Reset: opened from the link (web)
// or with the pasted code (phone apps); a valid new password signs the user in at once.
// Both screens offer passkey sign-in when this device supports it, since a passkey needs no password.
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { DEMO_MODE } from '../config/api';
import { isPasskeyCancellation, isPasskeySupported } from '../services/passkeyClient';
import { normalizeResetCode, verifyResetToken } from '../services/passwordReset';
import { validateNewPassword, MIN_PASSWORD_LENGTH } from '../utils/passwordPolicy';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function usePasskeySignIn(setError: (message: string | null) => void, setBusy: (busy: boolean) => void) {
  const { loginWithPasskey } = useAuth();
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!DEMO_MODE) isPasskeySupported().then(setAvailable);
  }, []);
  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await loginWithPasskey();
    } catch (error: any) {
      if (!isPasskeyCancellation(error)) setError(error.message || 'Passkey sign-in failed.');
    } finally {
      setBusy(false);
    }
  };
  return { available, signIn };
}

function PasskeyOption({ onPress, disabled }: { onPress: () => void; disabled: boolean }) {
  return (
    <View style={styles.passkeyBox}>
      <Text style={styles.hint}>Have a passkey on this device? You can sign in without a password.</Text>
      <TouchableOpacity
        style={[styles.button, styles.secondaryButton, disabled && styles.buttonDisabled]}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Sign in with a passkey"
      >
        <Text style={styles.secondaryButtonText}>🔑 Sign in with a passkey</Text>
      </TouchableOpacity>
    </View>
  );
}

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.logo}>⛵</Text>
          <Text style={styles.brand}>Sailing AI</Text>
        </View>
        <View style={styles.form}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.errorBox} accessibilityRole="alert">
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

// ---- Forgot password ---------------------------------------------------------------------

interface ForgotPasswordProps {
  onBackToLogin: () => void;
  /** Opens the reset screen for a code typed from the email (phone apps). */
  onHaveCode: () => void;
}

export function ForgotPasswordScreen({ onBackToLogin, onHaveCode }: ForgotPasswordProps) {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const passkey = usePasskeySignIn(setError, setBusy);

  const submit = async () => {
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError('Please enter a valid email address');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setSentMessage(await requestPasswordReset(email));
    } catch (e: any) {
      setError(e.message || 'Could not send the reset email. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell
      title="Forgot password?"
      subtitle="Enter your account email and we'll send you a link to set a new password."
    >
      {sentMessage ? (
        <View style={styles.successBox} accessibilityRole="alert">
          <Text style={styles.successText}>{sentMessage}</Text>
          <Text style={styles.successText}>The link works once and expires in 30 minutes.</Text>
        </View>
      ) : (
        <>
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Email Address</Text>
            <TextInput
              style={styles.input}
              placeholder="your@email.com"
              placeholderTextColor="#999"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              onSubmitEditing={submit}
            />
          </View>
          <ErrorBox message={error} />
          <TouchableOpacity
            style={[styles.button, styles.primaryButton, busy && styles.buttonDisabled]}
            onPress={submit}
            disabled={busy}
            accessibilityRole="button"
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Send reset link</Text>}
          </TouchableOpacity>
        </>
      )}

      <TouchableOpacity style={styles.linkRow} onPress={onHaveCode} disabled={busy} accessibilityRole="button">
        <Text style={styles.link}>I have a reset code</Text>
      </TouchableOpacity>

      {passkey.available && <PasskeyOption onPress={passkey.signIn} disabled={busy} />}
      {sentMessage && <ErrorBox message={error} />}

      <TouchableOpacity style={styles.linkRow} onPress={onBackToLogin} disabled={busy} accessibilityRole="button">
        <Text style={styles.link}>← Back to sign in</Text>
      </TouchableOpacity>
    </Shell>
  );
}

// ---- Reset password ----------------------------------------------------------------------

interface ResetPasswordProps {
  /** Token from the emailed link; when absent the user types the code from the email. */
  initialToken?: string | null;
  onRequestNewLink: () => void;
  onCancel: () => void;
}

export function ResetPasswordScreen({ initialToken, onRequestNewLink, onCancel }: ResetPasswordProps) {
  const { resetPassword } = useAuth();
  const [code, setCode] = useState(initialToken ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // null = not checked yet (or offline); false = invalid/expired
  const [linkValid, setLinkValid] = useState<boolean | null>(null);
  const passkey = usePasskeySignIn(setError, setBusy);

  // Check a link as soon as it opens, so an expired one is reported before the user types a password
  useEffect(() => {
    if (!initialToken) return;
    let active = true;
    verifyResetToken(initialToken)
      .then((valid) => active && setLinkValid(valid))
      .catch(() => undefined); // offline: the reset itself reports the problem
    return () => {
      active = false;
    };
  }, [initialToken]);

  const submit = async () => {
    const token = normalizeResetCode(code);
    if (!token) {
      setError('Enter the reset code from the email (43 letters, digits, - and _), or open the link.');
      return;
    }
    const problem = validateNewPassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await resetPassword(token, password);
      // Signed in: the app switches to the main screens
    } catch (e: any) {
      setError(e.message || 'Could not reset the password. Please try again.');
      setBusy(false);
    }
  };

  if (linkValid === false) {
    return (
      <Shell title="Link expired" subtitle="This reset link is invalid, has expired or was already used.">
        <TouchableOpacity
          style={[styles.button, styles.primaryButton]}
          onPress={onRequestNewLink}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>Send a new link</Text>
        </TouchableOpacity>
        {passkey.available && <PasskeyOption onPress={passkey.signIn} disabled={busy} />}
        <ErrorBox message={error} />
        <TouchableOpacity style={styles.linkRow} onPress={onCancel} accessibilityRole="button">
          <Text style={styles.link}>← Back to sign in</Text>
        </TouchableOpacity>
      </Shell>
    );
  }

  return (
    <Shell
      title="Set a new password"
      subtitle="You'll be signed in straight away. Other devices are signed out; your passkeys keep working."
    >
      {!initialToken && (
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Reset code (from the email)</Text>
          <TextInput
            style={styles.input}
            placeholder="Paste the code or the link"
            placeholderTextColor="#999"
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
          />
        </View>
      )}
      <View style={styles.inputGroup}>
        <Text style={styles.label}>New password</Text>
        <TextInput
          style={styles.input}
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          placeholderTextColor="#999"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          autoComplete="password-new"
          editable={!busy}
        />
      </View>
      <View style={styles.inputGroup}>
        <Text style={styles.label}>Confirm new password</Text>
        <TextInput
          style={styles.input}
          placeholder="Type it again"
          placeholderTextColor="#999"
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          autoComplete="password-new"
          editable={!busy}
          onSubmitEditing={submit}
        />
      </View>
      <ErrorBox message={error} />
      <TouchableOpacity
        style={[styles.button, styles.primaryButton, busy && styles.buttonDisabled]}
        onPress={submit}
        disabled={busy}
        accessibilityRole="button"
      >
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Reset password and sign in</Text>}
      </TouchableOpacity>

      {passkey.available && <PasskeyOption onPress={passkey.signIn} disabled={busy} />}

      <TouchableOpacity style={styles.linkRow} onPress={onRequestNewLink} disabled={busy} accessibilityRole="button">
        <Text style={styles.link}>Send me a new link</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.linkRow} onPress={onCancel} disabled={busy} accessibilityRole="button">
        <Text style={styles.link}>Cancel</Text>
      </TouchableOpacity>
    </Shell>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  scrollContent: { flexGrow: 1, padding: 20, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { alignItems: 'center', marginTop: 40, marginBottom: 24 },
  logo: { fontSize: 48, marginBottom: 6 },
  brand: { fontSize: 28, fontWeight: 'bold', color: '#0066CC' },
  form: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  title: { fontSize: 22, fontWeight: 'bold', color: '#333', marginBottom: 8 },
  subtitle: { fontSize: 14, color: '#666', marginBottom: 20 },
  inputGroup: { marginBottom: 18 },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
    backgroundColor: '#FAFAFA',
    color: '#333',
  },
  button: { borderRadius: 8, padding: 16, alignItems: 'center', marginTop: 8 },
  primaryButton: { backgroundColor: '#0066CC' },
  secondaryButton: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#0066CC' },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  secondaryButtonText: { color: '#0066CC', fontSize: 16, fontWeight: '600' },
  passkeyBox: { marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#EEE' },
  hint: { fontSize: 13, color: '#666' },
  linkRow: { alignItems: 'center', marginTop: 16 },
  link: { fontSize: 14, color: '#0066CC', fontWeight: 'bold' },
  errorBox: {
    backgroundColor: '#FDECEA',
    borderColor: '#F5C2C0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  errorText: { color: '#B3261E', fontSize: 14 },
  successBox: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  successText: { color: '#1B5E20', fontSize: 14, marginBottom: 4 },
});
