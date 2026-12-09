/**
 * Mouse-hover messages for the app's buttons (v3.1 #4): what each button will do.
 * Keyed by the button's accessibility label or its text (case, emoji and symbols ignored).
 * A `disabled` text is shown while the button is greyed out.
 */
export interface ButtonTip {
  tip: string;
  disabled?: string;
}

export const BUTTON_TIPS: Record<string, ButtonTip> = {
  // Sailing → Passage Planning
  'compare routes': { tip: 'Compare two passage routes made with different forecasts (NOAA GRIB, Windy, Open-Meteo) in a table of differences' },
  simulation: { tip: 'Run a simulated passage with changing weather to see the alerts and re-routing' },
  'start route simulation': { tip: 'Run a simulated passage with changing weather to see the alerts and re-routing' },
  'stop sim': { tip: 'Stop the running simulation' },
  'stop simulation': { tip: 'Stop the running simulation' },
  'load saved route in profile': { tip: 'Open the routes saved in your profile and load one into the planner' },
  'view saved routes': { tip: 'Open the routes saved in your profile' },
  'fetch weather': { tip: 'Get the forecast along the route from the Weather Source (Online: Windy or Open-Meteo; GRIB: the file on this device)' },
  'auto create passage route': {
    tip: 'Plan the passage with your polar and the forecast: waypoints, departure, ETA, sails or engine, average speed. Opens Passage → Passage Plan',
    disabled: 'Fetch Weather First: the passage route is planned with the forecast along the route',
  },
  'auto create passage route fetch weather first': { tip: 'Fetch Weather First: the passage route is planned with the forecast along the route' },
  'reverse route': { tip: 'Swap the start and end points' },
  'save route': { tip: 'Save the planned route to your profile' },
  'save route to profile': { tip: 'Save the planned route to your profile' },
  'save the planned route to your profile': { tip: 'Save the planned route to your profile' },
  'use gps for start point': { tip: 'Use the current GPS position as the start point' },
  gps: { tip: 'Use the current GPS position as the start point' },
  'open map': { tip: 'Open a map to look up a position, then paste it into the field' },
  'pick date': { tip: 'Pick the departure date from a calendar' },
  'use the recommended arrive by time': { tip: 'Set Arrive by to the recommended morning arrival (Settings → Passage settings)' },
  recommend: { tip: 'Set Arrive by to the recommended morning arrival (Settings → Passage settings)' },
  'weather source online': { tip: 'Forecasts from Windy (with your key) or Open-Meteo; a GRIB on the device is used when offline' },
  'weather source grib': { tip: 'Forecasts only from the GRIB file on this device: no network needed. Shows the GRIB commands' },
  'import a grib file': { tip: 'Load a GRIB file (Saildocs, NOAA filter, LuckGrib, XyGrib...) to use offline' },
  'import grib file': { tip: 'Load a GRIB file (Saildocs, NOAA filter, LuckGrib, XyGrib...) to use offline' },
  'download noaa gfs grib for the route': { tip: 'Download a NOAA GFS GRIB for the route area and passage time (Settings → NOAA GRIB), kept for offline use' },
  'download grib for route': { tip: 'Download a NOAA GFS GRIB for the route area and passage time (Settings → NOAA GRIB), kept for offline use' },
  'remove the grib file': { tip: 'Remove the GRIB file from this device' },
  'show how to download the grib by hand from noaa': { tip: 'Step-by-step instructions for the NOAA GRIB filter page (gribfilter.php?ds=gfs_0p25)' },
  'dismiss the grib error': { tip: 'Hide this GRIB error' },
  'comfort sailing mode': { tip: 'Plan for comfort: reef early, avoid hard upwind legs' },
  'speed sailing mode': { tip: 'Plan for the fastest passage' },
  'mixed sailing mode': { tip: 'Balance speed and comfort' },
  'export to route tab': { tip: 'Make this the active route on the Route tab' },
  'run simulation': { tip: 'Sail the route in simulation with changing weather' },
  'restart simulation': { tip: 'Start the simulation again from the start' },
  'start route': { tip: 'Start following the route with live GPS tracking' },
  'stop tracking': { tip: 'Stop GPS tracking' },
  'yes, reroute': { tip: 'Use the new route that avoids the storm' },
  'no, continue': { tip: 'Keep the current route' },
  'load the copenhagen to oslo example': { tip: 'Fill the planner with the Copenhagen → Oslo sample passage' },
  'load the example passage': { tip: 'Fill the planner with the Copenhagen → Oslo example passage' },
  'dismiss the example offer': { tip: 'Hide the example offer' },
  // Passage
  'make active passage': { tip: 'Make this plan the active passage: Route tab, Monitor Agent and the server agent use it' },
  'reset the checklist': { tip: 'Untick every checklist item for a new passage' },
  'check storm warnings now': { tip: 'Ask the US National Weather Service for storm and hurricane warnings along the route now' },
  'let the server watch this passage': { tip: 'The server checks storm warnings on a schedule and fetches a new NOAA GRIB every 24 h, with push notifications' },
  'update passage plan': { tip: 'Plan the passage again with the newest forecast; the new plan can be compared with the old one' },
  'dismiss the forecast update': { tip: 'Keep the current passage plan' },
  // Route
  'add a new waypoint to the route': { tip: 'Add a waypoint at the end of the route' },
  'delete this waypoint from the route': { tip: 'Delete this waypoint (asks first)' },
  "edit this waypoint's details": { tip: 'Edit the name, position and sails of this waypoint' },
  'move waypoint up in the route order': { tip: 'Move this waypoint earlier in the route' },
  'move waypoint down in the route order': { tip: 'Move this waypoint later in the route' },
  'export the current route to a gpx file': { tip: 'Save the route as a GPX file for a chart plotter' },
  'import waypoints from a gpx file': { tip: 'Load waypoints from a GPX file' },
  'activate route for navigation': { tip: 'Start navigating this route' },
  // Monitor Agent
  'auto logging': { tip: 'Turn the hourly passage log on or off' },
  'record a log entry now': { tip: 'Write a passage log entry now' },
  'log entry now': { tip: 'Write a passage log entry now' },
  'refresh forecast accuracy': { tip: 'Compare the forecasts with what was measured' },
  acknowledge: { tip: 'Confirm you have seen this alert and stop the alarm' },
  // Polar
  'choose polar file': { tip: 'Pick a polar CSV file to import' },
  'import polar and use it': { tip: 'Import the polar and use it for planning' },
  'start from the sample polar table': { tip: 'Fill in a sample polar table to edit' },
  'show the recommended sails': { tip: 'Show the sail plan recommended for these conditions' },
  // Settings
  'save passage settings': { tip: 'Save buffer time, planning speed, arrival hour and engine threshold' },
  'restore default passage settings': { tip: 'Put the default passage settings back (not saved until you press Save)' },
  'operation log': { tip: 'Write every action to Sailing_AI_Run.log in the app folder' },
  'show the latest operation log lines': { tip: 'Show the newest lines of Sailing_AI_Run.log' },
  'server fetches a new grib every 24 hours': { tip: 'The server fetches a new NOAA GRIB every 24 h for the watched passage and says when to update the plan' },
  validate: { tip: 'Check the Windy API key with Windy.com' },
  'clear saved api key': { tip: 'Remove the Windy API key from this device' },
  'get free api key from windy.com': { tip: 'Open Windy.com to get a free API key' },
  'export gpx': { tip: 'Save the route as a GPX file' },
  // Account and app
  'sign in': { tip: 'Sign in to your Sailing AI account' },
  'sign out': { tip: 'Sign out of this device' },
  'sign in with a passkey': { tip: 'Sign in with a passkey (fingerprint, face or security key)' },
  'create account': { tip: 'Create a Sailing AI account' },
  'clear errors': { tip: 'Clear the list of errors' },
  'i understand and accept the disclaimer': { tip: 'Accept the disclaimer and open the app' },
  close: { tip: 'Close' },
  cancel: { tip: 'Close without changes' },
  save: { tip: 'Save the changes' },
};

/** Lower case, without emoji, arrows and other symbols */
export function tipKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s',.&→-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The hover text for a button: its tip when one is known, the "disabled" variant while greyed
 * out, otherwise its accessibility label (which describes what it does) when that adds something.
 */
export function buttonTip(label: string | null | undefined, text: string | null | undefined, disabled = false): string | null {
  for (const k of [label, text]) {
    if (!k) continue;
    const t = BUTTON_TIPS[tipKey(k)];
    if (t) return disabled && t.disabled ? t.disabled : t.tip;
  }
  const l = label?.trim();
  if (l && tipKey(l) !== tipKey(text ?? '')) return l;
  return null;
}
