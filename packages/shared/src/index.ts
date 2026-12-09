/**
 * @sailing-ai/shared: code used by both the app and the backend, so both apply the same rules.
 *
 *   grib            GRIB1/GRIB2 decoder (wind, gusts, waves) for offline weather
 *   noaaGribFilter  NOAA NOMADS GRIB filter requests: area, forecast hours, variables, resolution
 *   nwsAlerts       NWS active alerts: which are storm or hurricane warnings, how often to check
 *
 * The app (Metro, Jest, tsc) uses the TypeScript source in src/. The backend uses the compiled
 * dist/ (built by `npm run build:shared` in backend/, which runs before its build, tests and dev).
 */
export * from './grib';
export * from './noaaGribFilter';
export * from './nwsAlerts';
