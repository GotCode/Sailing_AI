// Loads the Google Maps JavaScript API once (web only).
//
// Uses the documented "dynamic library import" bootstrap parameters (loading=async + callback)
// and resolves with the `google.maps` namespace. Safe to call many times.

let loadPromise: Promise<any> | null = null;
const CALLBACK_NAME = '__sailingAiGoogleMapsReady';
const LOAD_TIMEOUT_MS = 15000;

export function loadGoogleMaps(apiKey: string): Promise<any> {
  // Browser globals through globalThis: the app's type-check has no DOM library
  const w = globalThis as any;
  const doc = w.document;
  if (typeof w.window === 'undefined' || !doc) {
    return Promise.reject(new Error('Google Maps JavaScript API is only available in a browser'));
  }

  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  if (loadPromise) return loadPromise;

  if (!apiKey) {
    return Promise.reject(new Error('EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is not set'));
  }

  loadPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      loadPromise = null;
      reject(new Error('Timed out loading Google Maps (offline?)'));
    }, LOAD_TIMEOUT_MS);

    // Google calls this if the key is invalid / not authorised for this referrer
    w.gm_authFailure = () => {
      clearTimeout(timer);
      loadPromise = null;
      reject(new Error('Google Maps rejected the API key (check key restrictions and billing)'));
    };

    w[CALLBACK_NAME] = () => {
      clearTimeout(timer);
      delete w[CALLBACK_NAME];
      resolve(w.google.maps);
    };

    const params = new URLSearchParams({
      key: apiKey,
      v: 'weekly',
      loading: 'async',
      callback: CALLBACK_NAME,
    });
    const script = doc.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      clearTimeout(timer);
      loadPromise = null;
      script.remove();
      reject(new Error('Could not load the Google Maps script (offline or blocked)'));
    };
    doc.head.appendChild(script);
  });

  return loadPromise;
}
