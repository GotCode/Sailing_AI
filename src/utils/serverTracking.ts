/**
 * What the "Server agent: new NOAA forecast" checkbox of a passage plan can do and says
 * (v3.1.3), from the tick saved with the plan and the server agent's status. The server tracks
 * one passage per account.
 */
export interface TrackingStatus {
  registered: boolean;
  routeId?: string;
  name?: string;
  lastGribCycle?: string;
  nextGribAt?: string;
  waitingForDeparture?: boolean;
  lastGribError?: string;
}

export interface TrackingInput {
  /** Ticked on this plan */
  checked: boolean;
  signedIn: boolean;
  /** Settings → NOAA GRIB → "Server: Fetch new GRIB every 24 hours" (the server fetches nothing when off) */
  serverRefresh: boolean;
  /** Server agent status; null when not known (offline, not signed in) */
  status: TrackingStatus | null;
  routeId: string;
  /** The app runs in demo mode: there is no Sailing AI server */
  demo?: boolean;
  /** A Sailing AI server answers; null while not checked yet */
  serverReachable?: boolean | null;
  /** The server's address for messages */
  serverHost?: string;
}

export interface TrackingState {
  canToggle: boolean;
  /** The server is tracking (or waiting to start tracking) this plan */
  tracking: boolean;
  warning: boolean;
  message: (when: (iso?: string) => string) => string;
  /**
   * Safety warning shown prominently when the server is not tracking the passage (v3.1.3):
   * 'danger' when the plan is ticked, 'caution' when server tracking is not available at all.
   */
  alert: { level: 'danger' | 'caution'; text: string } | null;
}

/** Why the server cannot track a passage now, or null when it can */
export function serverUnavailableReason(i: TrackingInput): string | null {
  if (i.demo) return 'The app runs in demo mode: there is no Sailing AI server.';
  if (i.serverReachable === false) return `No Sailing AI server answers${i.serverHost ? ` at ${i.serverHost}` : ''} (not running, or no connection).`;
  if (!i.signedIn) return 'The app is not signed in to a Sailing AI account.';
  if (!i.status) return 'The Sailing AI server cannot be reached now.';
  return null;
}

const SELF_CHECK =
  'No new NOAA forecast and no plan-update alerts will come from the server: check the forecast yourself before departure and regularly during the passage.';

/** The safety warning for the plan */
export function trackingAlert(i: TrackingInput, tracking: boolean): TrackingState['alert'] {
  const reason = serverUnavailableReason(i);
  if (i.checked && !tracking) {
    const why = reason ?? (i.serverRefresh ? 'The server is tracking another passage, or stopped tracking this one.' : '"Server: Fetch new GRIB every 24 hours" is off in Settings → NOAA GRIB.');
    return { level: 'danger', text: `⚠ The server is NOT tracking this passage. ${why} ${SELF_CHECK}` };
  }
  if (i.checked && tracking && !i.serverRefresh) {
    return { level: 'danger', text: `⚠ "Server: Fetch new GRIB every 24 hours" is off in Settings → NOAA GRIB. ${SELF_CHECK}` };
  }
  if (!i.checked && reason) return { level: 'caution', text: `⚠ Server tracking and monitoring are not available. ${reason} ${SELF_CHECK}` };
  return null;
}

export function serverTrackingState(i: TrackingInput): TrackingState {
  const st = baseTrackingState(i);
  return { ...st, alert: trackingAlert(i, st.tracking) };
}

function baseTrackingState(i: TrackingInput): Omit<TrackingState, 'alert'> {
  const s = i.status;
  const mine = !!s?.registered && s.routeId === i.routeId;
  const other = !!s?.registered && s.routeId !== i.routeId ? s.name ?? 'another passage' : null;
  const state = (canToggle: boolean, tracking: boolean, warning: boolean, message: TrackingState['message']): Omit<TrackingState, 'alert'> => ({
    canToggle,
    tracking,
    warning,
    message,
  });

  // The tick is a setting of the plan: it can always be changed, signed in or not (off-grid)
  if (!i.signedIn) {
    return i.checked
      ? state(true, false, true, () =>
          'Saved with this plan. The server starts tracking it when the app is signed in to a Sailing AI account with a server connection; the plan works without it.'
        )
      : state(true, false, false, () =>
          'Tick to have the server fetch a new NOAA GRIB (Settings → NOAA GRIB) every 24 hours from this passage’s departure and tell you when the plan should be updated. Needs a Sailing AI account: until you sign in, the tick is saved with the plan.'
        );
  }
  if (!i.checked) {
    return state(true, false, false, () =>
      'Tick to let the server fetch a new NOAA GRIB (Settings → NOAA GRIB) every 24 hours from this passage’s departure and tell you when the plan should be updated.' +
        (other ? ` Ticking replaces the server’s tracking of "${other}".` : '')
    );
  }
  if (!i.serverRefresh) {
    return state(true, false, true, () => 'Ticked, but "Server: Fetch new GRIB every 24 hours" is off in Settings → NOAA GRIB: the server fetches no new forecast.');
  }
  if (!s) return state(true, false, true, () => 'Ticked, but the server cannot be reached now: the tracking status is not known.');
  if (other) {
    return state(true, false, true, () => `The server now tracks "${other}". Untick and tick again to track this passage instead.`);
  }
  if (!mine) {
    return state(true, false, true, () => 'The server no longer tracks this passage (stopped, or a day past its ETA). Untick and tick again to track it.');
  }
  const error = s.lastGribError ? ` Last NOAA download failed: ${s.lastGribError}` : '';
  if (s.waitingForDeparture) {
    return state(true, true, !!error, (when) => `Tracking starts at departure, ${when(s.nextGribAt)}, then a new NOAA GRIB every 24 hours.${error}`);
  }
  return state(true, true, !!error, (when) =>
    `✓ The server is tracking this passage${s.lastGribCycle ? ` · NOAA GRIB ${s.lastGribCycle}` : ''}${s.nextGribAt ? ` · next ${when(s.nextGribAt)}` : ' · first GRIB shortly'}.${error}`
  );
}

/**
 * A ticked plan the server does not track yet, while the server tracks nothing else: register
 * it now (ticked offline or before signing in). Another passage is never replaced silently.
 */
export function needsRegistration(i: TrackingInput): boolean {
  return i.checked && i.signedIn && !!i.status && !i.status.registered;
}
