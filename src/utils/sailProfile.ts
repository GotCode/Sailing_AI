/**
 * Lagoon 440 sail plan, side view (v3.1.4): the sails of a configuration drawn on the owner's
 * Lagoon 440 profile drawing (assets/lagoon440-profile.png, 302 x 480 px, bow to the right; the
 * drawing's own main and jib removed so the chosen sails are drawn in their place).
 *
 * All points are in the drawing's pixels. The rig (mast, boom, forestay, shroud) is drawn as lines
 * on the drawing's own positions.
 */
import { SailConfiguration } from '../types/sailing';
import { HEADSAIL_FURL, REEF_HOIST } from './catamaranView';

export type Pt = [number, number];

export const PROFILE = { width: 302, height: 480 };
/** The view is wider than the drawing so a spinnaker set ahead of the bow fits */
export const PROFILE_VIEW = { width: 360, height: 480 };

export const RIG = {
  masthead: [171, 8] as Pt,
  mastFoot: [188, 428] as Pt,
  gooseneck: [186, 384] as Pt,
  boomEnd: [42, 363] as Pt,
  forestayTop: [176, 72] as Pt,
  tack: [286, 428] as Pt,
  /** Bow fitting for the Code 0 and gennaker */
  bowTack: [294, 428] as Pt,
  shroudTop: [176, 95] as Pt,
  shroudFoot: [141, 425] as Pt,
};

export type ProfileSailKind = 'mainsail' | 'headsail' | 'stormJib' | 'codeZero' | 'gennaker' | 'spinnaker';

export interface ProfileSail {
  kind: ProfileSailKind;
  /** SVG path in the drawing's pixels */
  d: string;
  label: string;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const f = (p: Pt) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** Full main: luff on the mast, foot on the boom, roached leech (as in the drawing) */
const MAIN = { head: [172, 14] as Pt, leechCtrl: [60, 140] as Pt };

/**
 * The mainsail for a reef: a reef lowers the head down the mast (hoist = REEF_HOIST) and the clew
 * comes forward along the boom a little.
 */
export function mainsailPath(reefLevel = 0): string {
  const hoist = REEF_HOIST[Math.min(3, Math.max(0, reefLevel))];
  const g = RIG.gooseneck;
  const sx = 0.85 + 0.15 * hoist;
  const s = (p: Pt): Pt => [g[0] + (p[0] - g[0]) * sx, g[1] + (p[1] - g[1]) * hoist];
  // Keep the luff on the mast: the head on the mast line at the reefed height
  const headY = g[1] + (MAIN.head[1] - g[1]) * hoist;
  const t = (headY - RIG.masthead[1]) / (RIG.mastFoot[1] - RIG.masthead[1]);
  const head = lerp(RIG.masthead, RIG.mastFoot, t);
  const clew = s(RIG.boomEnd);
  const ctrl = s(MAIN.leechCtrl);
  return `M ${f(head)} Q ${f(ctrl)} ${f(clew)} L ${f(g)} Z`;
}

/** Genoa (headsail) on the forestay; furled to HEADSAIL_FURL of its size, from the tack */
export function headsailPath(headsailReef = 0): string {
  const size = HEADSAIL_FURL[Math.min(3, Math.max(0, headsailReef))];
  const t = RIG.tack;
  const scale = (p: Pt): Pt => [t[0] + (p[0] - t[0]) * size, t[1] + (p[1] - t[1]) * size];
  const head = scale(lerp(RIG.tack, RIG.forestayTop, 0.97));
  const clew = scale([150, 400]);
  const leechCtrl = scale([158, 230]);
  return `M ${f(t)} L ${f(head)} Q ${f(leechCtrl)} ${f(clew)} Z`;
}

/** The sails a configuration sets, in drawing order (back to front) */
export function profileSails(c: SailConfiguration): ProfileSail[] {
  const sails: ProfileSail[] = [];
  if (c.mainSail) {
    sails.push({ kind: 'mainsail', d: mainsailPath(c.reefLevel ?? 0), label: c.reefLevel ? `Main, reef ${c.reefLevel}` : 'Full main' });
  }
  if (c.jib) {
    const pct = Math.round(HEADSAIL_FURL[Math.min(3, Math.max(0, c.headsailReef ?? 0))] * 100);
    sails.push({ kind: 'headsail', d: headsailPath(c.headsailReef ?? 0), label: c.headsailReef ? `Genoa ${pct}%` : 'Genoa' });
  }
  if (c.stormJib) {
    // Small, on the forestay low down, sheeted well forward of the mast
    const head = lerp(RIG.tack, RIG.forestayTop, 0.38);
    sails.push({ kind: 'stormJib', d: `M ${f(RIG.tack)} L ${f(head)} Q 232 330 ${f([222, 410])} Z`, label: 'Storm jib' });
  }
  if (c.codeZero) {
    // Masthead to the bow, nearly straight luff, clew aft by the cockpit
    const head: Pt = [174, 18];
    sails.push({ kind: 'codeZero', d: `M ${f(RIG.bowTack)} Q 262 200 ${f(head)} Q 140 230 ${f([140, 404])} Z`, label: 'Code 0' });
  }
  if (c.asymmetrical) {
    // Gennaker: full, round luff well forward of the forestay
    const head: Pt = [174, 22];
    sails.push({ kind: 'gennaker', d: `M ${f(RIG.bowTack)} Q 330 170 ${f(head)} Q 118 220 ${f([118, 396])} Z`, label: 'Gennaker' });
  }
  if (c.spinnaker) {
    // Symmetric spinnaker set on a pole ahead of the bow
    const head: Pt = [174, 14];
    sails.push({
      kind: 'spinnaker',
      d: `M ${f(head)} Q 392 140 ${f([330, 392])} Q 282 430 ${f([232, 398])} Q 196 210 ${f(head)} Z`,
      label: 'Spinnaker',
    });
  }
  return sails;
}
