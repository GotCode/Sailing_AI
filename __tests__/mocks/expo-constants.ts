// Minimal expo-constants mock for Node-based tests.
const Constants = {
  expoConfig: {
    extra: {
      googleMaps: { android: false, ios: false },
      passkeys: { rpId: null as string | null },
    },
  },
};
export default Constants;
