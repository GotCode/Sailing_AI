/**
 * 3D outline of a Lagoon 440 catamaran and its sails, drawn from the port quarter, high angle
 * (behind and to port of the boat, looking down), for the Polar tab (v3.0 #10).
 *
 * Model coordinates in metres: x forward (bow +), y to starboard (+), z up from the waterline.
 * Dimensions are approximate: LOA 13.6 m, beam 7.7 m, mast ~21 m above the water.
 * The geometry is pure data so it can be tested without rendering.
 */
import { SailConfiguration } from '../types/sailing';

export type Vec3 = [number, number, number];

export type FaceKind =
  | 'hull'
  | 'hull-side'
  | 'deck'
  | 'cabin'
  | 'window'
  | 'trampoline'
  | 'mast'
  | 'stay'
  | 'boom'
  | 'mainsail'
  | 'headsail'
  | 'codeZero'
  | 'gennaker'
  | 'spinnaker'
  | 'stormJib'
  | 'water';

export interface Face3D {
  kind: FaceKind;
  points: Vec3[];
  /** Draw as a line (stroke only), e.g. mast and boom */
  line?: boolean;
}

export interface Face2D {
  kind: FaceKind;
  points: [number, number][];
  line?: boolean;
  depth: number;
}

export const LAGOON_440 = {
  loa: 13.61,
  beam: 7.7,
  hullOffset: 2.95, // centre line of each hull from the boat's centre line
  hullWidth: 1.5,
  freeboard: 1.55,
  mastX: 1.2,
  mastFoot: 2.9,
  mastTop: 21.0,
  boomZ: 4.3,
  boomEndX: -4.6,
  forestayX: 6.3,
  bowspritX: 7.3,
};

/** Named sail plans matching the configurations used by the polar ("Sailing Polar Configuration") */
export interface SailPreset {
  id: string;
  label: string;
  /** Typical true wind range (knots) and angles */
  use: string;
  config: SailConfiguration;
}

const base: SailConfiguration = {
  mainSail: false,
  jib: false,
  asymmetrical: false,
  spinnaker: false,
  codeZero: false,
  stormJib: false,
  reefLevel: 0,
  headsailReef: 0,
};

export const SAIL_PRESETS: SailPreset[] = [
  { id: 'full-main-genoa', label: 'Full main + genoa', use: '6–15 kts, close-hauled to beam reach', config: { ...base, mainSail: true, jib: true } },
  { id: 'main-code0', label: 'Full main + Code 0', use: '4–12 kts, 50–100° TWA', config: { ...base, mainSail: true, codeZero: true } },
  { id: 'main-gennaker', label: 'Full main + gennaker', use: '6–16 kts, 100–150° TWA', config: { ...base, mainSail: true, asymmetrical: true } },
  { id: 'spinnaker', label: 'Spinnaker (main down)', use: '6–18 kts, 140–180° TWA', config: { ...base, spinnaker: true } },
  { id: 'reef1', label: '1st reef + genoa', use: '15–20 kts', config: { ...base, mainSail: true, jib: true, reefLevel: 1 } },
  { id: 'reef2', label: '2nd reef + reefed genoa', use: '20–25 kts', config: { ...base, mainSail: true, jib: true, reefLevel: 2, headsailReef: 1 } },
  { id: 'reef3', label: '3rd reef + small genoa', use: '25–32 kts', config: { ...base, mainSail: true, jib: true, reefLevel: 3, headsailReef: 2 } },
  { id: 'storm', label: '3rd reef + storm jib', use: '32+ kts / heavy weather', config: { ...base, mainSail: true, stormJib: true, reefLevel: 3 } },
];

/** Mainsail hoist as a fraction of the full luff for each reef */
export const REEF_HOIST = [1, 0.8, 0.64, 0.48];
/** Headsail size (fraction of the full genoa) for each headsail reef */
export const HEADSAIL_FURL = [1, 0.75, 0.5, 0.35];

/** A short description of the sails set in a configuration */
export function describeSails(c: SailConfiguration): string {
  const parts: string[] = [];
  if (c.mainSail) parts.push(c.reefLevel ? `main (reef ${c.reefLevel})` : 'full main');
  if (c.jib) parts.push(c.headsailReef ? `genoa (${Math.round(HEADSAIL_FURL[Math.min(3, c.headsailReef)] * 100)}%)` : 'genoa');
  if (c.codeZero) parts.push('Code 0');
  if (c.asymmetrical) parts.push('gennaker');
  if (c.spinnaker) parts.push('spinnaker');
  if (c.stormJib) parts.push('storm jib');
  return parts.length ? parts.join(' + ') : 'bare poles';
}

/** The preset matching a configuration (e.g. the recommendation), or null */
export function matchPreset(c: SailConfiguration): SailPreset | null {
  const key = (x: SailConfiguration) =>
    [x.mainSail, x.jib, x.codeZero, x.asymmetrical, x.spinnaker, x.stormJib, x.mainSail ? x.reefLevel ?? 0 : 0, x.jib ? x.headsailReef ?? 0 : 0].join('|');
  return SAIL_PRESETS.find((p) => key(p.config) === key(c)) ?? null;
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Rotate a point about the vertical axis through (cx, cy) by `deg` (positive swings the aft end to port) */
function swing(p: Vec3, cx: number, cy: number, deg: number): Vec3 {
  const a = (deg * Math.PI) / 180;
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a), p[2]];
}

/** Curve a sail edge outward (belly) by sampling a quadratic between a and b with control offset */
function curve(a: Vec3, b: Vec3, bulge: Vec3, steps = 6): Vec3[] {
  const mid = lerp(a, b, 0.5);
  const ctrl: Vec3 = [mid[0] + bulge[0], mid[1] + bulge[1], mid[2] + bulge[2]];
  const pts: Vec3[] = [];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1],
      u * u * a[2] + 2 * u * t * ctrl[2] + t * t * b[2],
    ]);
  }
  return pts;
}

function hullFaces(side: -1 | 1): Face3D[] {
  const L = LAGOON_440;
  const cy = side * L.hullOffset;
  const w = L.hullWidth / 2;
  const sternX = -L.loa / 2;
  const bowX = L.loa / 2;
  // Deck outline (plan view), bow pointed
  const deck: Vec3[] = [
    [sternX, cy - w, L.freeboard],
    [bowX - 2.2, cy - w, L.freeboard],
    [bowX, cy, L.freeboard + 0.15],
    [bowX - 2.2, cy + w, L.freeboard],
    [sternX, cy + w, L.freeboard],
  ];
  const keel = (p: Vec3, depth: number): Vec3 => [p[0], cy + (p[1] - cy) * 0.55, -depth];
  const faces: Face3D[] = [];
  // Topsides: each deck edge down to the waterline
  for (let i = 0; i < deck.length; i++) {
    const a = deck[i];
    const b = deck[(i + 1) % deck.length];
    const ad = a[0] >= bowX - 0.01 ? 0.2 : 0.5;
    const bd = b[0] >= bowX - 0.01 ? 0.2 : 0.5;
    faces.push({ kind: i === 4 ? 'hull' : 'hull-side', points: [a, b, keel(b, bd), keel(a, ad)] });
  }
  faces.push({ kind: 'deck', points: deck });
  return faces;
}

/** All faces of the boat with the given sails. `sheetDeg` swings the sails off the centre line. */
export function buildCatamaran(c: SailConfiguration, sheetDeg = 18): Face3D[] {
  const L = LAGOON_440;
  const faces: Face3D[] = [];
  const water: Vec3[] = [
    [-11, -8, 0],
    [11, -8, 0],
    [11, 8, 0],
    [-11, 8, 0],
  ];
  faces.push({ kind: 'water', points: water });
  faces.push(...hullFaces(-1), ...hullFaces(1));

  // Bridge deck and saloon
  const bd = L.hullOffset - L.hullWidth / 2;
  faces.push({ kind: 'deck', points: [[-5.2, -bd, 1.5], [3.4, -bd, 1.5], [3.4, bd, 1.5], [-5.2, bd, 1.5]] });
  const cab = { aft: -3.6, fwd: 2.6, y: 2.6, z0: 1.5, z1: 2.85 };
  faces.push({ kind: 'cabin', points: [[cab.aft, -cab.y, cab.z0], [cab.fwd, -cab.y, cab.z0], [cab.fwd - 0.6, -cab.y + 0.2, cab.z1], [cab.aft, -cab.y + 0.2, cab.z1]] });
  faces.push({ kind: 'window', points: [[cab.aft + 0.8, -cab.y + 0.02, 2.05], [cab.fwd - 1.2, -cab.y + 0.02, 2.05], [cab.fwd - 1.4, -cab.y + 0.12, 2.6], [cab.aft + 0.8, -cab.y + 0.12, 2.6]] });
  faces.push({ kind: 'cabin', points: [[cab.aft, -cab.y, cab.z0], [cab.aft, cab.y, cab.z0], [cab.aft, cab.y - 0.2, cab.z1], [cab.aft, -cab.y + 0.2, cab.z1]] });
  faces.push({ kind: 'cabin', points: [[cab.aft, -cab.y + 0.2, cab.z1], [cab.fwd - 0.6, -cab.y + 0.2, cab.z1], [cab.fwd - 0.6, cab.y - 0.2, cab.z1], [cab.aft, cab.y - 0.2, cab.z1]] });
  faces.push({ kind: 'trampoline', points: [[3.4, -bd, 1.35], [L.forestayX, -bd, 1.35], [L.forestayX, bd, 1.35], [3.4, bd, 1.35]] });

  // Rig
  const mastFoot: Vec3 = [L.mastX, 0, L.mastFoot];
  const mastTop: Vec3 = [L.mastX, 0, L.mastTop];
  faces.push({ kind: 'mast', points: [mastFoot, mastTop], line: true });
  const forestayBase: Vec3 = [L.forestayX, 0, 1.6];
  const forestayTop: Vec3 = [L.mastX, 0, L.mastTop - 1.6];
  faces.push({ kind: 'stay', points: [forestayBase, forestayTop], line: true });
  const boomEnd = swing([L.boomEndX, 0, L.boomZ], L.mastX, 0, sheetDeg);
  faces.push({ kind: 'boom', points: [[L.mastX, 0, L.boomZ], boomEnd], line: true });

  if (c.mainSail) {
    const hoist = REEF_HOIST[Math.min(3, Math.max(0, c.reefLevel ?? 0))];
    const tack: Vec3 = [L.mastX, 0, L.boomZ + 0.1];
    const head: Vec3 = [L.mastX, 0, L.boomZ + (L.mastTop - 0.4 - L.boomZ) * hoist];
    // Square-top head and roach, swung with the boom; reefing lowers the head and shortens the foot slightly
    const clew = swing([L.boomEndX + (1 - hoist) * 0.6, 0, L.boomZ + 0.15], L.mastX, 0, sheetDeg);
    const headAft = swing([L.mastX - 2.2 * hoist, 0, head[2] - 0.3], L.mastX, 0, sheetDeg + 2);
    const roach = curve(clew, headAft, [0.9, 0, 0]);
    faces.push({ kind: 'mainsail', points: [tack, clew, ...roach, headAft, head] });
  }

  const headsail = (kind: FaceKind, tack: Vec3, headT: number, clewX: number, clewZ: number, sheet: number, bulge: number) => {
    const head = lerp(tack, forestayTop, headT);
    const clew = swing([clewX, 0, clewZ], tack[0], tack[1], sheet);
    const foot = curve(tack, clew, [0, bulge * 0.5, -0.2]);
    const leech = curve(clew, head, [0, bulge, 0]);
    faces.push({ kind, points: [tack, ...foot, clew, ...leech, head] });
  };

  if (c.jib) {
    const size = HEADSAIL_FURL[Math.min(3, Math.max(0, c.headsailReef ?? 0))];
    // Furled genoa: smaller luff and clew further forward
    const clewX = L.forestayX - (L.forestayX - 0.2) * size;
    headsail('headsail', forestayBase, 0.15 + 0.85 * size, clewX, 2.2 + (1 - size) * 1.2, sheetDeg * 0.8, 0.9 * size);
  }
  if (c.stormJib) {
    const inner: Vec3 = [4.3, 0, 1.7];
    const head = lerp(inner, [L.mastX, 0, 14], 0.55);
    const clew: Vec3 = swing([2.6, 0, 2.6], inner[0], inner[1], sheetDeg * 0.8);
    faces.push({ kind: 'stormJib', points: [inner, clew, head] });
  }
  if (c.codeZero) {
    const tack: Vec3 = [L.bowspritX, 0, 1.7];
    const head: Vec3 = [L.mastX + 0.2, 0, L.mastTop - 0.3];
    const clew = swing([-0.6, 0, 3.0], tack[0], tack[1], sheetDeg * 1.3);
    faces.push({ kind: 'codeZero', points: [tack, ...curve(tack, clew, [0, 1.4, -0.3]), clew, ...curve(clew, head, [0.4, 1.6, 0]), head] });
  }
  if (c.asymmetrical) {
    const tack: Vec3 = [L.bowspritX, 0, 1.6];
    const head: Vec3 = [L.mastX + 0.3, 0, L.mastTop - 0.8];
    const clew = swing([-1.5, 0, 3.4], tack[0], tack[1], Math.max(18, sheetDeg * 1.2));
    faces.push({ kind: 'gennaker', points: [tack, ...curve(tack, clew, [1.0, 2.2, -0.5]), clew, ...curve(clew, head, [2.5, 3.2, 1.0]), ...curve(head, tack, [2.4, 0.4, 0])] });
  }
  if (c.spinnaker) {
    const head: Vec3 = [L.mastX + 0.6, 0, L.mastTop - 0.6];
    const tackPort: Vec3 = [L.forestayX + 0.2, -L.hullOffset, 2.4];
    const clewStbd: Vec3 = [L.forestayX - 0.6, L.hullOffset + 0.6, 2.6];
    faces.push({ kind: 'spinnaker', points: [tackPort, ...curve(tackPort, clewStbd, [3.0, 0, -0.6]), clewStbd, ...curve(clewStbd, head, [4.2, 1.8, 1.0]), head, ...curve(head, tackPort, [4.2, -1.8, 1.0])] });
  }
  return faces;
}

export interface Camera {
  /** Degrees from dead astern toward port (0 = from astern, 90 = from abeam to port) */
  azimuthDeg: number;
  /** Degrees above the horizon */
  elevationDeg: number;
  /** Distance from the boat centre (m) */
  distance: number;
  /** Point looked at */
  target: Vec3;
}

/** "Port-Aft high angle": behind and to port of the boat, looking down at it */
export const PORT_AFT_HIGH: Camera = { azimuthDeg: 58, elevationDeg: 26, distance: 46, target: [0.5, 0, 8.5] };

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.sqrt(dot(a, a)) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function cameraPosition(cam: Camera): Vec3 {
  const az = (cam.azimuthDeg * Math.PI) / 180;
  const el = (cam.elevationDeg * Math.PI) / 180;
  // Astern = -x, port = -y
  return [
    cam.target[0] - cam.distance * Math.cos(el) * Math.cos(az),
    cam.target[1] - cam.distance * Math.cos(el) * Math.sin(az),
    cam.target[2] + cam.distance * Math.sin(el),
  ];
}

/**
 * Perspective projection to screen coordinates (x right, y down), sorted far to near so they can
 * be painted in order, and scaled to fit a width × height box with a margin.
 */
export function projectFaces(faces: Face3D[], cam: Camera, width: number, height: number, margin = 10): Face2D[] {
  const eye = cameraPosition(cam);
  const fwd = unit(sub(cam.target, eye));
  const right = unit(cross(fwd, [0, 0, 1]));
  const up = cross(right, fwd);
  const raw = faces.map((f) => {
    let depthSum = 0;
    const pts = f.points.map((p) => {
      const v = sub(p, eye);
      const d = Math.max(0.1, dot(v, fwd));
      depthSum += d;
      return [dot(v, right) / d, -dot(v, up) / d] as [number, number];
    });
    return { kind: f.kind, line: f.line, points: pts, depth: depthSum / f.points.length };
  });
  // Fit everything except the water plane
  const fit = raw.filter((f) => f.kind !== 'water').flatMap((f) => f.points);
  const xs = fit.map((p) => p[0]);
  const ys = fit.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min((width - 2 * margin) / (maxX - minX || 1), (height - 2 * margin) / (maxY - minY || 1));
  const offX = (width - (maxX - minX) * scale) / 2 - minX * scale;
  const offY = (height - (maxY - minY) * scale) / 2 - minY * scale;
  const out = raw.map((f) => ({
    ...f,
    points: f.points.map(([x, y]) => [x * scale + offX, y * scale + offY] as [number, number]),
  }));
  // Water first, then far to near
  return out.sort((a, b) => (a.kind === 'water' ? -1 : b.kind === 'water' ? 1 : b.depth - a.depth));
}
