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
