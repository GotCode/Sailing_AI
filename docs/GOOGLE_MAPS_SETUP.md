# Google Maps Setup

Google Maps is the default route map on Android, iOS and web. If no key is configured (or the map can't load, e.g. offline at sea), the app automatically falls back to the built-in **offline route chart**. Users can switch between the two with the *Google Map / Chart (offline)* toggle above the map.

## 1. Create keys (Google Cloud Console)

1. Create or select a project and enable billing.
2. Enable the APIs you need: **Maps SDK for Android**, **Maps SDK for iOS**, **Maps JavaScript API**.
3. Create **one key per platform** and restrict each one:

| Key | Application restriction | API restriction |
|---|---|---|
| Android | Android apps → package `com.sailing.lagoon440` + SHA-1 of your signing cert (EAS: `eas credentials`) | Maps SDK for Android |
| iOS | iOS apps → bundle id `com.sailing.lagoon440` | Maps SDK for iOS |
| Web | Websites → your domains (e.g. `https://sailing.example.com/*`, `http://localhost:8081/*` for dev) | Maps JavaScript API |

The web key is visible in the browser by design; the referrer restriction is what protects it.

## 2. Provide the keys

| Variable | Used by | Where to set it |
|---|---|---|
| `GOOGLE_MAPS_ANDROID_API_KEY` | `app.config.js` → react-native-maps config plugin → AndroidManifest | local `.env` or EAS env var (secret) |
| `GOOGLE_MAPS_IOS_API_KEY` | `app.config.js` → Info.plist | local `.env` or EAS env var (secret) |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | web bundle (`src/config/maps.ts`) | local `.env`, `deploy/.env`, or Docker build arg |
| `EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID` | optional web map styling | same as above |
| `EXPO_PUBLIC_DEFAULT_MAP_TYPE` | `standard` / `satellite` / `hybrid` (default) / `terrain` | same as above |

EAS builds:

```bash
eas env:create --environment production --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --visibility secret
eas env:create --environment production --name GOOGLE_MAPS_IOS_API_KEY --value <key> --visibility secret
```

## 3. Build

Native API keys are compiled into the app, so a **development or production build** is required (`npm run build:android:apk`, or `npx expo run:android`). The Google provider on iOS does not work inside Expo Go; there the toggle falls back to the offline chart if no iOS key was built in.

## How it works

| File | Role |
|---|---|
| `app.config.js` | Injects native keys into the `react-native-maps` plugin; exposes only `true/false` flags to JS |
| `src/config/maps.ts` | Reads config; `isGoogleMapsAvailable()` per platform |
| `src/components/maps/mapModel.ts` | Platform-independent markers, legs, hazard circles and camera framing (unit-tested, AT-MAP-*) |
| `src/components/maps/GoogleRouteMap.tsx` | Native renderer — `react-native-maps` with `PROVIDER_GOOGLE` |
| `src/components/maps/GoogleRouteMap.web.tsx` | Web renderer — Maps JavaScript API (Metro picks `.web.tsx` automatically) |
| `src/services/googleMapsLoader.ts` | Loads the JS API once; detects bad keys (`gm_authFailure`), offline and timeouts |
| `src/components/RouteMapView.tsx` | Google map by default, offline chart fallback/toggle, existing simulation & tracking controls |
