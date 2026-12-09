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
  /** Settings → NOAA GRIB → "Server: Fetch new GRIB every 24 hours" (master switch) */
  serverRefresh: boolean;
  /** Server agent status; null when not known (offline, not signed in) */
  status: TrackingStatus | null;
  routeId: string;
}

export interface TrackingState {
  canToggle: boolean;
  /** The server is tracking (or waiting to start tracking) this plan */
  tracking: boolean;
  warning: boolean;
  message: (when: (iso?: string) => string) => string;
}

export function serverTrackingState(i: TrackingInput): TrackingState {
  const s = i.status;
  const mine = !!s?.registered && s.routeId === i.routeId;
  const other = !!s?.registered && s.routeId !== i.routeId ? s.name ?? 'another passage' : null;
  const state = (canToggle: boolean, tracking: boolean, warning: boolean, message: TrackingState['message']): TrackingState => ({
    canToggle,
    tracking,
    warning,
    message,
  });

  if (!i.signedIn) {
    return state(false, false, false, () =>
      'Sign in to a Sailing AI account to let the server track this passage with a new NOAA forecast every 24 hours from its departure.'
    );
  }
  if (!i.serverRefresh && !i.checked) {
    return state(false, false, false, () => 'Turned off in Settings → NOAA GRIB ("Server: Fetch new GRIB every 24 hours").');
  }
  if (!i.checked) {
    return state(true, false, false, () =>
      'Tick to let the server fetch a new NOAA GRIB (Settings → NOAA GRIB) every 24 hours from this passage’s departure and tell you when the plan should be updated.' +
        (other ? ` Ticking replaces the server’s tracking of "${other}".` : '')
    );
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
