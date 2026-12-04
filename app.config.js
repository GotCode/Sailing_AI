// Dynamic Expo config: extends app.json with build-time secrets from the environment.
//
// Google Maps keys are read from env vars (or a local, git-ignored .env file) and passed to
// the react-native-maps config plugin, which writes them into the native projects at build
// time. They are never committed. See docs/GOOGLE_MAPS_SETUP.md.
//
//   GOOGLE_MAPS_ANDROID_API_KEY  - Maps SDK for Android key
//   GOOGLE_MAPS_IOS_API_KEY      - Maps SDK for iOS key
//   GOOGLE_MAPS_API_KEY          - fallback used for both if the platform keys are unset
//   EXPO_PUBLIC_GOOGLE_MAPS_API_KEY - Maps JavaScript API key for the web build (read in src/config/maps.ts)
//
// Passkeys (docs/PASSKEYS.md):
//   EXPO_PUBLIC_PASSKEY_RP_ID    - passkey domain (= backend WEBAUTHN_RP_ID), e.g. sailing.example.com.
//                                  Adds the iOS Associated Domain "webcredentials:<domain>" and
//                                  enables the passkey UI in the native apps.

module.exports = ({ config }) => {
  const androidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  const iosKey = process.env.GOOGLE_MAPS_IOS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';

  // Per Expo docs, react-native-maps must be configured in exactly one place.
  const plugins = (config.plugins || []).filter(
    (p) => (Array.isArray(p) ? p[0] : p) !== 'react-native-maps'
  );

  // Push notifications (weather alerts): notification permission + Android channel support
  if (!plugins.some((p) => (Array.isArray(p) ? p[0] : p) === 'expo-notifications')) {
    plugins.push(['expo-notifications', { color: '#0066CC' }]);
  }

  const mapsPluginOptions = {};
  if (androidKey) mapsPluginOptions.androidGoogleMapsApiKey = androidKey;
  if (iosKey) mapsPluginOptions.iosGoogleMapsApiKey = iosKey;
  if (androidKey || iosKey) {
    plugins.push(['react-native-maps', mapsPluginOptions]);
  }

  const passkeyRpId = (process.env.EXPO_PUBLIC_PASSKEY_RP_ID || '').trim();
  const ios = { ...(config.ios || {}) };
  if (passkeyRpId) {
    const domains = new Set([...(ios.associatedDomains || []), `webcredentials:${passkeyRpId}`]);
    ios.associatedDomains = [...domains];
  }

  return {
    ...config,
    ios,
    plugins,
    extra: {
      ...(config.extra || {}),
      // Only booleans reach the JS bundle - the keys themselves stay in the native config.
      googleMaps: {
        android: Boolean(androidKey),
        ios: Boolean(iosKey),
      },
      passkeys: { rpId: passkeyRpId || null },
      ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
    },
  };
};
