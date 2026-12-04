// Backend API configuration.
//
// Values come from EXPO_PUBLIC_* environment variables, which Expo inlines at build time
// (see .env.example). They must be read as literal `process.env.EXPO_PUBLIC_X` expressions
// for the inlining to work, so don't destructure process.env here.

/** Base URL of the Sailing AI backend, including the /api prefix. */
export const API_URL: string = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';

/**
 * Demo mode lets the app run without a backend: any credentials log in locally and cloud
 * features (route sync, alerts via the server) are unavailable.
 *
 * Off by default. Turn it on only for UI testing without a backend, by building with
 * EXPO_PUBLIC_DEMO_MODE=true.
 */
export const DEMO_MODE: boolean = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';
