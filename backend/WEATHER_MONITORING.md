# Weather Monitoring Agent

Weather monitoring runs on the backend. The app starts a passage, then reports the boat's position
at the interval set in the user's profile. The agent checks the weather along the remaining route
on a schedule and alerts the user by push notification and SMS, including when the app is closed.

```
 App (Weather Monitor screen)                    Backend (API process)
 ─────────────────────────────                   ──────────────────────────────────────────
 Start  ── POST /api/monitor/start ─────────────► WeatherMonitor document created (MongoDB)
                                                   │
 every checkInIntervalMinutes (while app open):    │  Agent tick (every minute):
 Check in ─ POST /api/monitor/check-in ─────────►  │   claim due passages (lease)
   ◄──── status, alerts, ETA ─────────────────────  │   every intervalHours: Windy forecasts
                                                   │     for boat, waypoints, every 50 nm
                                                   │   new/worse alerts → one push (+ SMS if critical)
 Push notifications ◄── Expo ◄────────────────────  │   no check-in for 3 intervals → "lost contact"
```

## Code

| File | Purpose |
|---|---|
| `src/services/weather/monitorAgent.ts` | Scheduler: claims due passages, runs checks, sends notifications |
| `src/services/weather/session.ts` | One weather check; waypoint arrival; contact deadline |
| `src/services/weather/analysis.ts` | Check points, alert rules, alert de-duplication, messages |
| `src/services/weather/windyClient.ts` | Windy Point Forecast API (wind from GFS, waves from GFS Wave) |
| `src/services/weather/sun.ts` | Sunrise/sunset for the daylight-arrival check |
| `src/services/weather/stormTactic.ts` | Lagoon 440 heavy-weather tactic (same rules as the app) |
| `src/services/weather/config.ts` | Settings defaults, bounds and validation |
| `src/services/notifier.ts` | Expo push and Twilio SMS delivery |
| `src/models/WeatherMonitor.ts` | Passage state in MongoDB |
| `src/routes/monitor.ts` | `/api/monitor` endpoints |

## Behaviour

- **What is checked:** the boat's position, every remaining waypoint, and points every 50 nm along
  each remaining leg (at most 20 points per check; waypoints are kept first when thinning).
- **Alerts** (one per type per point, using the worst forecast value and when it starts):
  - `storm`: wind over 40 kts (if `avoidStorms`), critical. Replaces `high_wind` at that point.
  - `high_wind`: over `maxWindSpeed`. Severity by how far over (×1.2 medium, ×1.5 high, ×2 critical).
  - `high_waves`: over `maxWaveHeight`, same grading. Skipped where Windy has no wave data.
  - `squall`: gusts more than 15 kts above the mean wind, high.
  - `storm_handling`: 25 kts or more; Lagoon 440 tactic for the user's storm equipment.
  - `daytime_arrival`: estimated arrival at the final waypoint outside sunrise + 30 min to
    sunset − 30 min at the destination. Uses the boat's reported speed, else the speed between
    check-ins, else 6 kts; distance is measured through every remaining waypoint.
- **Notifications:** one push per check listing the worst new alert ("+N more"), plus an SMS when any
  new alert is critical. An alert is only sent again if it gets more severe, or if it clears and
  later returns. After a check with nothing new, a short passage update is pushed (if
  `passageUpdates` is on).
- **Waypoints:** reached within 1 nm, when the app reports them, or when passed (the boat is closer
  to the following waypoint than that waypoint is). Monitoring ends when the final waypoint is reached.
- **Lost contact:** if the app does not check in for 3 × `checkInIntervalMinutes` (at least 30 min),
  the user is warned once by push and SMS. Monitoring continues from the last known position.
- **Failures:** if every forecast request in a check fails, previous alerts are kept and the check is
  retried after 15, 30, 60… minutes (capped at `intervalHours`). The user is warned on the second
  failure in a row, or straight away if no Windy key is configured.
- **Reliability:** state lives in MongoDB, so a restart loses nothing. Each passage is claimed with
  a 15 minute lease, so several API instances can run the agent without double checks or double alerts.

## API

All endpoints need `Authorization: Bearer <jwt>`.

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/api/monitor/start` | `{ route: { id?, name, waypoints: [{ id, name, latitude, longitude, order }] }, position: { latitude, longitude, sogKnots?, cogDegrees? } }` | `201 { monitor, warnings }`. Replaces any running passage. `503` if no Windy key on the server. |
| POST | `/api/monitor/check-in` | `{ position, arrivedWaypointIds? }` | `{ monitor }`; `404` if nothing is being monitored |
| GET | `/api/monitor/current` | | `{ monitor \| null, forecastAvailable }` (active passage, else the most recent) |
| POST | `/api/monitor/stop` | | `{ monitor }` |
| POST | `/api/monitor/check-now` | | `{ monitor }`; `429` if checked in the last 5 minutes |

`monitor` includes `status`, `alerts`, `summary` (distance remaining, ETA, speed and its source),
`lastCheckAt`, `nextCheckAt`, `lastCheckStatus`, `lastCheckError`, `lastCheckInAt`,
`checkInIntervalMinutes` and `contactLost`.

Settings are read and changed through `GET`/`PUT /api/auth/profile` (`weatherMonitoringConfig`);
see the table in `DEPLOYMENT.md`.

## Limits to know about

- The app can only check in while it is open: phones suspend background timers. The app checks in
  as soon as it is reopened, and the server warns the user if reports stop.
- Alerts use the whole forecast window at every point, not the time the boat is expected there,
  so they can warn about weather the boat may miss. This errs on the side of caution.
- The SMS and push channels depend on Twilio and Expo being configured; the monitor screen shows a
  warning when no device or channel can receive alerts.
