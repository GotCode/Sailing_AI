// Minimal expo-location mock for Node-based tests.
export const geocodeAsync = async (_address: string) => [] as Array<{ latitude: number; longitude: number }>;
export const getCurrentPositionAsync = async () => ({ coords: { latitude: 0, longitude: 0 } });
export const requestForegroundPermissionsAsync = async () => ({ status: 'denied' });
export enum Accuracy {
  Balanced = 3,
  High = 4,
  BestForNavigation = 6,
}
export const getForegroundPermissionsAsync = async () => ({ status: 'denied' });
export const watchPositionAsync = async (_options: unknown, _callback: unknown) => ({ remove: () => {} });
