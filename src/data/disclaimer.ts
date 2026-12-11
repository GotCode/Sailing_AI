/**
 * Safety disclaimer (v3.0). Shown on first launch (must be accepted), in Settings → About and,
 * in short form, under the passage recommendation on the Sailing tab.
 *
 * Changing the wording? Increase DISCLAIMER_VERSION so everyone is asked to accept it again.
 */

export const DISCLAIMER_VERSION = 1;

export const DISCLAIMER_TITLE = 'For planning assistance only. Not for navigation.';

export const DISCLAIMER_SHORT =
  'Sailing AI is a planning aid. It is not a replacement for official charts, notices to mariners, ' +
  'official weather forecasts or good seamanship. The skipper is always responsible for the safety ' +
  'of the vessel and crew.';

/** One line under the departure / arrival recommendation */
export const DISCLAIMER_PLAN_NOTE = 'Planning aid only: check the route against official charts and forecasts before you sail.';

export interface DisclaimerSection {
  title: string;
  text: string;
}

export const DISCLAIMER_INTRO =
  'Sailing AI is provided as an aid to passage planning and monitoring. It must not be used as the ' +
  'sole means of navigation or weather routing.';

export const DISCLAIMER_SECTIONS: DisclaimerSection[] = [
  {
    title: 'Navigation',
    text:
      'Routes, waypoints and ETAs are calculated without full knowledge of depths, hazards, traffic ' +
      'separation schemes, restricted areas or local regulations. Always check every route against ' +
      'current official charts and Notices to Mariners, and keep a proper lookout in accordance with COLREGs.',
  },
  {
    title: 'Weather',
    text:
      'Forecasts, including GRIB data downloaded or stored offline, are computer model output. They can ' +
      'be wrong, out of date or too coarse to show local effects such as squalls, gusts, sea breezes or ' +
      'wind acceleration around headlands. Always check official forecasts and warnings from your ' +
      'national meteorological service before and during a passage.',
  },
  {
    title: 'AI recommendations',
    text:
      'Suggested departure and arrival times, sail plans, engine use and storm re-routing are estimates ' +
      "based on polar data and forecasts. They may not suit your vessel's condition, crew experience or " +
      'the actual sea state.',
  },
  {
    title: 'Sensors and data',
    text:
      'GPS positions, speeds, wind values and log entries depend on device sensors and network ' +
      'availability, and may be inaccurate, delayed or missing. Depth is shown only when a depth ' +
      'sounder is connected.',
  },
  {
    title: 'Not a safety device',
    text:
      'Sailing AI is not a distress, alerting or collision-avoidance system. It does not replace ' +
      'VHF/DSC, EPIRB, AIS, radar or any safety equipment required by law.',
  },
  {
    title: 'Responsibility',
    text:
      'The skipper is solely responsible for the decision to sail, for the safety of the vessel and ' +
      'everyone on board, and for complying with all applicable laws. By using Sailing AI you accept ' +
      'that it is provided "as is", without warranty of any kind, and that its authors are not liable ' +
      'for any loss, damage or injury arising from its use.',
  },
];

export const DISCLAIMER_COPYRIGHT = '(C) 2025,2026 Code4Food';

/** Copyright line in Settings → About (centred) and the Profile tab footer */
export const COPYRIGHT_TEXT = '(C) 2025,2026 copyrights, created by Code4Food for those who love sailing, Enjoyed!';
