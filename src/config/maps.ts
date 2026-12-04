// Google Maps configuration.
//
// Keys are supplied at build time — never commit them:
//   - Web:     EXPO_PUBLIC_GOOGLE_MAPS_API_KEY   (inlined into the JS bundle; restrict it by
//              HTTP referrer in Google Cloud Console)
//   - Android: GOOGLE_MAPS_ANDROID_API_KEY       (baked into AndroidManifest via app.config.js;
//              restrict by package name + SHA-1)
//   - iOS:     GOOGLE_MAPS_IOS_API_KEY           (baked into Info.plist via app.config.js;
//              restrict by bundle identifier)
// See docs/GOOGLE_MAPS_SETUP.md.
import { Platform } from 'react-native';
import Constants from 'expo-constants';

export type SailingMapType = 'standard' | 'satellite' | 'hybrid' | 'terrain';

/** Browser key for the Maps JavaScript API (web build only). */
export const GOOGLE_MAPS_WEB_API_KEY: string = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '';

/** Optional Map ID (Cloud-based map styling / Advanced Markers) for the web map. */
export const GOOGLE_MAPS_WEB_MAP_ID: string = process.env.EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID || '';

/** Default basemap. Hybrid (satellite + labels) shows reefs and shoals best for sailors. */
export const DEFAULT_MAP_TYPE: SailingMapType =
  (process.env.EXPO_PUBLIC_DEFAULT_MAP_TYPE as SailingMapType) || 'hybrid';

interface NativeMapsExtra {
  android?: boolean;
  ios?: boolean;
}

function nativeKeyConfigured(): boolean {
  const extra = (Constants.expoConfig?.extra ?? {}) as { googleMaps?: NativeMapsExtra };
  if (Platform.OS === 'android') return !!extra.googleMaps?.android;
  if (Platform.OS === 'ios') return !!extra.googleMaps?.ios;
  return false;
}

/**
 * Whether the Google map can be shown on this platform. When false the app falls back to the
 * built-in offline route chart, which needs no network or key (useful at sea).
 */
export function isGoogleMapsAvailable(): boolean {
  if (Platform.OS === 'web') return GOOGLE_MAPS_WEB_API_KEY.length > 0;
  return nativeKeyConfigured();
}
