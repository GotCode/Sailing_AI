/**
 * Wind rose geometry (v3.1.2): the numbers the heading-up wind rose draws.
 *
 * Conventions: every direction is in degrees true, clockwise from north. Wind directions are
 * where the wind comes FROM; current set is where the water flows TO. A signed angle relative
 * to the bow is positive to starboard and negative to port (-180..180).
 */

export const norm = (d: number) => ((d % 360) + 360) % 360;
/** Signed difference a - b in -180..180 */
export const diff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Where the wind comes from relative to the bow: + starboard, - port */
export function signedTwa(heading: number, twd: number): number {
  return diff(twd, heading);
}

/**
 * Apparent wind from true wind and boat speed through the water. The apparent wind moves
 * forward and (upwind) strengthens as the boat speeds up.
 */
export function apparentWind(tws: number, twaSigned: number, boatSpeed: number): { awa: number; aws: number } {
  const t = rad(Math.abs(twaSigned));
  const x = tws * Math.cos(t) + boatSpeed; // along the bow
  const y = tws * Math.sin(t); // abeam
  const aws = Math.sqrt(x * x + y * y);
  const awa = aws === 0 ? 0 : deg(Math.atan2(y, x));
  return { awa: Math.round(awa) * (twaSigned < 0 ? -1 : 1), aws: Math.round(aws * 10) / 10 };
}

export interface WindTargets {
  /** Best-VMG true wind angles from the polar */
  upwind: number;
  downwind: number;
}

export type TargetMode = 'upwind' | 'downwind' | 'free';

/**
 * Is the boat sailing its target TWA? Upwind (TWA < 90) compares with the upwind target,
 * downwind with the downwind target. Within 10° counts as on target. A leg the boat can sail
 * straight to the mark, between the targets, is a free leg: never "on target".
 */
export function targetStatus(
  twaAbs: number,
  targets: WindTargets,
  freeLeg = false
): { mode: TargetMode; target?: number; offBy?: number; onTarget: boolean } {
  if (freeLeg) return { mode: 'free', onTarget: false };
  const mode: TargetMode = twaAbs < 90 ? 'upwind' : 'downwind';
  const target = mode === 'upwind' ? targets.upwind : targets.downwind;
  const offBy = Math.round(Math.abs(twaAbs - target));
  return { mode, target, offBy, onTarget: offBy < 10 };
}

/**
 * Can the mark be sailed straight to (no tacking or gybing)? True when its bearing is further
 * off the wind than the upwind target and closer than the downwind target.
 */
export function isFreeLeg(bearingToMark: number, twd: number, targets: WindTargets): boolean {
  const a = Math.abs(diff(bearingToMark, twd));
  return a > targets.upwind && a < targets.downwind;
}

/**
 * Recent wind shifts: the spread of the true wind direction samples around their (circular)
 * mean. `left` is the largest backing (anticlockwise) shift, `right` the largest veer, both as
 * signed degrees from the mean (left <= 0 <= right).
 */
export function windShiftRange(history: number[]): { mean: number; left: number; right: number } | null {
  const xs = history.filter((v) => Number.isFinite(v));
  if (xs.length < 2) return null;
  const sx = xs.reduce((a, v) => a + Math.sin(rad(v)), 0);
  const cx = xs.reduce((a, v) => a + Math.cos(rad(v)), 0);
  const mean = norm(deg(Math.atan2(sx, cx)));
  const devs = xs.map((v) => diff(v, mean));
  return { mean: Math.round(mean), left: Math.round(Math.min(0, ...devs)), right: Math.round(Math.max(0, ...devs)) };
}

/**
 * Whether a shift is a lift (lets the boat point closer to the mark) or a header. Upwind on
 * starboard tack (wind over the starboard side) a veer is a lift; on port tack a backing shift
 * is. Downwind it is the other way round.
 */
export function shiftKind(shiftDeg: number, tack: 'port' | 'starboard', mode: TargetMode): 'lift' | 'header' {
  const veer = shiftDeg > 0;
  const upwindLift = tack === 'starboard' ? veer : !veer;
  return mode === 'downwind' ? (upwindLift ? 'header' : 'lift') : upwindLift ? 'lift' : 'header';
}

/** Course over ground for a heading and boat speed through the water, with the current added */
export function courseWithCurrent(heading: number, boatSpeed: number, current?: { set: number; drift: number }): { cog: number; sog: number } {
  let x = boatSpeed * Math.sin(rad(heading));
  let y = boatSpeed * Math.cos(rad(heading));
  if (current && current.drift > 0) {
    x += current.drift * Math.sin(rad(current.set));
    y += current.drift * Math.cos(rad(current.set));
  }
  const sog = Math.sqrt(x * x + y * y);
  return { cog: sog === 0 ? norm(heading) : Math.round(norm(deg(Math.atan2(x, y)))), sog: Math.round(sog * 10) / 10 };
}

/**
 * The tide from the boat's motion (B&G tide correction): the ground track (COG, SOG) minus the
 * motion through the water (heading, boat speed). null without all four, or below 0.05 kn.
 */
export function currentFromMotion(heading?: number, boatSpeed?: number, cog?: number, sog?: number): { set: number; drift: number } | null {
  if (![heading, boatSpeed, cog, sog].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const x = sog! * Math.sin(rad(cog!)) - boatSpeed! * Math.sin(rad(heading!));
  const y = sog! * Math.cos(rad(cog!)) - boatSpeed! * Math.cos(rad(heading!));
  const drift = Math.sqrt(x * x + y * y);
  if (drift < 0.05) return null;
  return { set: Math.round(norm(deg(Math.atan2(x, y)))), drift: Math.round(drift * 10) / 10 };
}

/** A wind direction sample (time in ms) */
export interface WindSample {
  t: number;
  twd: number;
}

/** Keep the samples within the window (minutes) before `now`, and add the latest */
export function windWindow(samples: WindSample[], twd: number, now: number, minutes: number): WindSample[] {
  const kept = samples.filter((s) => now - s.t <= minutes * 60000);
  const last = kept[kept.length - 1];
  return last && last.twd === twd ? kept : [...kept, { t: now, twd }];
}

/**
 * Laylines: the courses over ground on port and starboard tack (or gybe) at the target angle,
 * with the current. Port tack has the wind over the port side: heading = TWD + target;
 * starboard tack: heading = TWD - target.
 */
export function laylines(
  twd: number,
  targets: WindTargets,
  mode: 'upwind' | 'downwind',
  boatSpeed: number,
  current?: { set: number; drift: number }
): { port: number; starboard: number; angle: number } {
  const angle = mode === 'upwind' ? targets.upwind : targets.downwind;
  return {
    angle,
    port: courseWithCurrent(norm(twd + angle), boatSpeed, current).cog,
    starboard: courseWithCurrent(norm(twd - angle), boatSpeed, current).cog,
  };
}

/** Upwind or downwind towards a direction (the mark, or the heading without one) */
export function legMode(towards: number, twd: number): 'upwind' | 'downwind' {
  return Math.abs(diff(towards, twd)) < 90 ? 'upwind' : 'downwind';
}

/** A true bearing shown in the chosen reference (magnetic = true - variation, east positive) */
export function inReference(trueDeg: number, reference: 'T' | 'M', variation = 0): number {
  return Math.round(norm(reference === 'M' ? trueDeg - variation : trueDeg));
}

/** Point on a heading-up rose: `bearing` true, the boat's heading at the top */
export function rosePoint(cx: number, cy: number, r: number, bearing: number, heading: number): { x: number; y: number } {
  const a = rad(bearing - heading);
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

/** SVG arc path on a heading-up rose between two true bearings, clockwise from `from` */
export function roseArc(cx: number, cy: number, r: number, from: number, to: number, heading: number): string {
  const sweep = norm(to - from);
  const a = rosePoint(cx, cy, r, from, heading);
  const b = rosePoint(cx, cy, r, from + sweep, heading);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export interface WindRoseInput {
  /** Boat heading, degrees true */
  heading: number;
  /** True wind direction (from), degrees true, and speed in knots */
  twd: number;
  tws: number;
  /** Boat speed through the water (kts); without it the apparent wind uses SOG, else 0 */
  boatSpeed?: number;
  cog?: number;
  sog?: number;
  bearingToWaypoint?: number;
  /** Distance to the waypoint, nautical miles */
  distanceToWaypoint?: number;
  current?: { set: number; drift: number };
  /** Recent true wind directions, oldest first */
  windHistory?: number[];
  targets: WindTargets;
  /** Polar target boat speed at the upwind/downwind target, used for laylines without boatSpeed */
  targetSpeed?: number;
  /**
   * Tide correction (default on): the laylines are courses over ground with the tide (the given
   * current, or the live COG/SOG against heading and boat speed). Off: headings, no tide.
   */
  tideCorrection?: boolean;
}

export const ON_TARGET_COLOR = '#2E7D32';
export const OFF_TARGET_COLOR = '#1E88E5';

/** Everything the wind rose shows, from the boat's and the wind's state */
export function windRoseModel(i: WindRoseInput) {
  const twaSigned = Math.round(signedTwa(i.heading, i.twd));
  const twaAbs = Math.abs(twaSigned);
  const tack: 'port' | 'starboard' = twaSigned < 0 ? 'port' : 'starboard';
  const speed = i.boatSpeed ?? i.sog ?? 0;
  const apparent = apparentWind(i.tws, twaSigned, speed);
  const freeLeg = i.bearingToWaypoint !== undefined && isFreeLeg(i.bearingToWaypoint, i.twd, i.targets);
  const status = targetStatus(twaAbs, i.targets, freeLeg);
  const mode = legMode(i.bearingToWaypoint ?? i.heading, i.twd);
  const laySpeed = i.boatSpeed ?? i.targetSpeed ?? speed;
  const layCurrent =
    i.tideCorrection === false ? undefined : i.current ?? currentFromMotion(i.heading, i.boatSpeed, i.cog, i.sog) ?? undefined;
  const lay = laylines(i.twd, i.targets, mode, laySpeed, layCurrent);
  const layTimes =
    !freeLeg && i.bearingToWaypoint !== undefined && i.distanceToWaypoint !== undefined
      ? timeToLaylines(i.distanceToWaypoint, i.bearingToWaypoint, lay, laySpeed)
      : null;
  const cog = i.cog ?? (i.current && i.current.drift > 0 ? courseWithCurrent(i.heading, speed, i.current).cog : undefined);
  const range = windShiftRange([...(i.windHistory ?? [])]);
  const shifts = range
    ? {
        ...range,
        // Which side of the mean is a lift on this tack (the other side is a header)
        leftKind: shiftKind(-1, tack, status.mode === 'free' ? mode : status.mode),
        rightKind: shiftKind(1, tack, status.mode === 'free' ? mode : status.mode),
      }
    : null;
  // Layline limits (B&G SailSteer): the laylines if the wind now backs or veers by the biggest
  // recent shifts (measured from the mean of the history window), as clockwise ranges [from, to]
  // of course over ground. Applied to the wind now, so the sector always surrounds the layline now
  // (v3.1.4: measured from the mean itself, the layline now sat on an edge whenever the wind now
  // was the most backed or veered of the window).
  const lows = [i.twd, ...(range ? [i.twd + range.left, i.twd + range.right] : [])];
  const layAt = lows.map((w) => laylines(w, i.targets, mode, laySpeed, layCurrent));
  const limits = (side: 'port' | 'starboard'): [number, number] => {
    const ds = layAt.map((l) => diff(l[side], lay[side]));
    return [Math.round(norm(lay[side] + Math.min(...ds))), Math.round(norm(lay[side] + Math.max(...ds)))];
  };
  return {
    twaSigned,
    twaAbs,
    tack,
    awa: apparent.awa,
    aws: apparent.aws,
    status,
    trueColor: status.onTarget ? ON_TARGET_COLOR : OFF_TARGET_COLOR,
    legMode: mode,
    laylines: lay,
    layTimes,
    layLimits: { port: limits('port'), starboard: limits('starboard') },
    /** The tide the laylines are corrected for (none when tide correction is off) */
    layCurrent,
    cog,
    shifts,
  };
}

/**
 * Time to the laylines and to the waypoint when the mark has to be tacked (or gybed) for: the
 * route is split into one leg on port tack and one on starboard along the layline courses.
 * `port` is how long the boat can stay on port tack before it reaches the starboard layline
 * (and the other way round). Null when the mark can be sailed straight to or the courses are
 * parallel.
 */
export function timeToLaylines(
  distanceNm: number,
  bearingToMark: number,
  lay: { port: number; starboard: number },
  speedKts: number
): { portHours: number; starboardHours: number; ttwHours: number } | null {
  if (!(distanceNm > 0) || !(speedKts > 0)) return null;
  const det = Math.sin(rad(lay.port - lay.starboard));
  if (Math.abs(det) < 1e-6) return null;
  const onPort = (distanceNm * Math.sin(rad(bearingToMark - lay.starboard))) / det;
  const onStarboard = (distanceNm * Math.sin(rad(lay.port - bearingToMark))) / det;
  if (onPort < 0 || onStarboard < 0) return null;
  return { portHours: onPort / speedKts, starboardHours: onStarboard / speedKts, ttwHours: (onPort + onStarboard) / speedKts };
}

/** Hours as h:mm:ss */
export function hms(hours: number): string {
  const s = Math.max(0, Math.round(hours * 3600));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Magnetic variation as text, e.g. 0.7°W */
export function variationText(variation: number): string {
  return `${Math.abs(variation).toFixed(1)}°${variation < 0 ? 'W' : 'E'}`;
}

/** Radius of a pointer's centroid: tip at rTip, base (half-width `halfDeg`) at rBase */
export function pointerLetterRadius(rTip: number, rBase: number, halfDeg: number): number {
  // Base corners lie at rBase off-axis; their projection on the axis is rBase·cos(halfDeg)
  return (rTip + 2 * rBase * Math.cos((halfDeg * Math.PI) / 180)) / 3;
}
