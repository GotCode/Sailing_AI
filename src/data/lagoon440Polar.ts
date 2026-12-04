// Comprehensive Lagoon 440 Polar Diagram Data
// Based on published performance data and sailing characteristics

import { PolarDiagram, SailPolarData } from '../types/polar';

/**
 * Factory specification for Lagoon 440:
 * - Length: 13.61m (44.7 ft)
 * - Beam: 7.7m (25.3 ft)
 * - Displacement: 12,000 kg (26,455 lbs)
 * - Sail area: 103 m² upwind, 213 m² with spinnaker
 * - Draft: 1.25m (4.1 ft)
 */

export const LAGOON_440_POLAR: PolarDiagram = {
  id: 'lagoon-440-default',
  name: 'Lagoon 440 - Factory Standard',
  boatType: 'Catamaran',
  boatModel: 'Lagoon 440',
  description: 'Factory standard polar diagram for Lagoon 440 catamaran. Based on clean hull, standard sails, and normal cruising load.',
  length: 13.61,
  beam: 7.7,
  displacement: 12.0,
  sailArea: {
    main: 54,
    jib: 49,
    genoa: 58,
    spinnaker: 110,
    asymmetrical: 105,
    codeZero: 95,
  },
  polarData: [
    // Main + Jib (Standard upwind/reaching configuration)
    {
      sailConfig: 'Main + Jib',
      description: 'Standard cruising configuration for upwind and reaching',
      windRange: { min: 6, max: 30 },
      curves: [
        {
          tws: 6,
          points: [
            { twa: 40, speed: 4.2, vmg: 3.2 },
            { twa: 45, speed: 4.5, vmg: 3.2 },
            { twa: 50, speed: 4.9, vmg: 3.1 },
            { twa: 52, speed: 5.1, vmg: 3.1 },
            { twa: 60, speed: 5.4, vmg: 2.7 },
            { twa: 75, speed: 5.6, vmg: 1.4 },
            { twa: 90, speed: 5.5, vmg: 0 },
            { twa: 110, speed: 5.2, vmg: -1.8 },
            { twa: 120, speed: 4.9, vmg: -2.4 },
            { twa: 135, speed: 4.5, vmg: -3.2 },
            { twa: 150, speed: 4.0, vmg: -3.5 },
            { twa: 165, speed: 3.5, vmg: -3.4 },
            { twa: 180, speed: 3.2, vmg: -3.2 },
          ],
        },
        {
          tws: 8,
          points: [
            { twa: 40, speed: 5.1, vmg: 3.9 },
            { twa: 45, speed: 5.5, vmg: 3.9 },
            { twa: 50, speed: 5.9, vmg: 3.8 },
            { twa: 52, speed: 6.0, vmg: 3.7 },
            { twa: 60, speed: 6.4, vmg: 3.2 },
            { twa: 75, speed: 6.7, vmg: 1.7 },
            { twa: 90, speed: 6.6, vmg: 0 },
            { twa: 110, speed: 6.3, vmg: -2.2 },
            { twa: 120, speed: 6.0, vmg: -3.0 },
            { twa: 135, speed: 5.5, vmg: -3.9 },
            { twa: 150, speed: 5.0, vmg: -4.3 },
            { twa: 165, speed: 4.4, vmg: -4.3 },
            { twa: 180, speed: 4.0, vmg: -4.0 },
          ],
        },
        {
          tws: 10,
          points: [
            { twa: 40, speed: 5.8, vmg: 4.4 },
            { twa: 45, speed: 6.3, vmg: 4.5 },
            { twa: 50, speed: 6.8, vmg: 4.4 },
            { twa: 52, speed: 6.7, vmg: 4.1 },
            { twa: 60, speed: 7.2, vmg: 3.6 },
            { twa: 75, speed: 7.6, vmg: 2.0 },
            { twa: 90, speed: 7.5, vmg: 0 },
            { twa: 110, speed: 7.2, vmg: -2.5 },
            { twa: 120, speed: 6.9, vmg: -3.5 },
            { twa: 135, speed: 6.4, vmg: -4.5 },
            { twa: 150, speed: 5.8, vmg: -5.0 },
            { twa: 165, speed: 5.1, vmg: -5.0 },
            { twa: 180, speed: 4.7, vmg: -4.7 },
          ],
        },
        {
          tws: 12,
          points: [
            { twa: 40, speed: 6.3, vmg: 4.8 },
            { twa: 45, speed: 6.9, vmg: 4.9 },
            { twa: 50, speed: 7.5, vmg: 4.8 },
            { twa: 52, speed: 7.3, vmg: 4.5 },
            { twa: 60, speed: 7.9, vmg: 4.0 },
            { twa: 75, speed: 8.4, vmg: 2.2 },
            { twa: 90, speed: 8.3, vmg: 0 },
            { twa: 110, speed: 8.0, vmg: -2.7 },
            { twa: 120, speed: 7.6, vmg: -3.8 },
            { twa: 135, speed: 7.1, vmg: -5.0 },
            { twa: 150, speed: 6.5, vmg: -5.6 },
            { twa: 165, speed: 5.7, vmg: -5.6 },
            { twa: 180, speed: 5.2, vmg: -5.2 },
          ],
        },
        {
          tws: 14,
          points: [
            { twa: 40, speed: 6.7, vmg: 5.1 },
            { twa: 45, speed: 7.4, vmg: 5.2 },
            { twa: 50, speed: 8.1, vmg: 5.2 },
            { twa: 52, speed: 7.8, vmg: 4.8 },
            { twa: 60, speed: 8.5, vmg: 4.3 },
            { twa: 75, speed: 9.0, vmg: 2.3 },
            { twa: 90, speed: 8.9, vmg: 0 },
            { twa: 110, speed: 8.6, vmg: -2.9 },
            { twa: 120, speed: 8.2, vmg: -4.1 },
            { twa: 135, speed: 7.7, vmg: -5.4 },
            { twa: 150, speed: 7.0, vmg: -6.1 },
            { twa: 165, speed: 6.2, vmg: -6.1 },
            { twa: 180, speed: 5.6, vmg: -5.6 },
          ],
        },
        {
          tws: 16,
          points: [
            { twa: 40, speed: 7.0, vmg: 5.4 },
            { twa: 45, speed: 7.8, vmg: 5.5 },
            { twa: 50, speed: 8.6, vmg: 5.5 },
            { twa: 52, speed: 8.2, vmg: 5.0 },
            { twa: 60, speed: 8.9, vmg: 4.5 },
            { twa: 75, speed: 9.5, vmg: 2.5 },
            { twa: 90, speed: 9.4, vmg: 0 },
            { twa: 110, speed: 9.1, vmg: -3.1 },
            { twa: 120, speed: 8.7, vmg: -4.4 },
            { twa: 135, speed: 8.1, vmg: -5.7 },
            { twa: 150, speed: 7.4, vmg: -6.4 },
            { twa: 165, speed: 6.5, vmg: -6.4 },
            { twa: 180, speed: 5.9, vmg: -5.9 },
          ],
        },
        {
          tws: 20,
          points: [
            { twa: 40, speed: 7.4, vmg: 5.7 },
            { twa: 45, speed: 8.3, vmg: 5.9 },
            { twa: 50, speed: 9.2, vmg: 5.9 },
            { twa: 52, speed: 8.7, vmg: 5.3 },
            { twa: 60, speed: 9.5, vmg: 4.8 },
            { twa: 75, speed: 10.2, vmg: 2.6 },
            { twa: 90, speed: 10.1, vmg: 0 },
            { twa: 110, speed: 9.8, vmg: -3.4 },
            { twa: 120, speed: 9.3, vmg: -4.7 },
            { twa: 135, speed: 8.7, vmg: -6.2 },
            { twa: 150, speed: 8.0, vmg: -6.9 },
            { twa: 165, speed: 7.0, vmg: -6.9 },
            { twa: 180, speed: 6.4, vmg: -6.4 },
          ],
        },
        {
          tws: 25,
          points: [
            { twa: 40, speed: 7.7, vmg: 5.9 },
            { twa: 45, speed: 8.7, vmg: 6.2 },
            { twa: 50, speed: 9.7, vmg: 6.2 },
            { twa: 52, speed: 9.1, vmg: 5.6 },
            { twa: 60, speed: 10.0, vmg: 5.0 },
            { twa: 75, speed: 10.7, vmg: 2.8 },
            { twa: 90, speed: 10.6, vmg: 0 },
            { twa: 110, speed: 10.3, vmg: -3.5 },
            { twa: 120, speed: 9.8, vmg: -4.9 },
            { twa: 135, speed: 9.2, vmg: -6.5 },
            { twa: 150, speed: 8.4, vmg: -7.3 },
            { twa: 165, speed: 7.4, vmg: -7.3 },
            { twa: 180, speed: 6.7, vmg: -6.7 },
          ],
        },
      ],
    },
    // Main + Genoa (Light air/racing configuration)
    {
      sailConfig: 'Main + Genoa',
      description: 'Larger headsail for better light air performance',
      windRange: { min: 4, max: 20 },
      curves: [
        {
          tws: 6,
          points: [
            { twa: 40, speed: 4.5, vmg: 3.4 },
            { twa: 45, speed: 4.9, vmg: 3.5 },
            { twa: 52, speed: 5.4, vmg: 3.3 },
            { twa: 60, speed: 5.7, vmg: 2.9 },
            { twa: 75, speed: 5.9, vmg: 1.5 },
            { twa: 90, speed: 5.8, vmg: 0 },
            { twa: 110, speed: 5.4, vmg: -1.8 },
            { twa: 120, speed: 5.1, vmg: -2.6 },
            { twa: 135, speed: 4.7, vmg: -3.3 },
            { twa: 150, speed: 4.2, vmg: -3.6 },
            { twa: 180, speed: 3.4, vmg: -3.4 },
          ],
        },
        {
          tws: 10,
          points: [
            { twa: 40, speed: 6.2, vmg: 4.7 },
            { twa: 45, speed: 6.7, vmg: 4.7 },
            { twa: 52, speed: 7.1, vmg: 4.4 },
            { twa: 60, speed: 7.6, vmg: 3.8 },
            { twa: 75, speed: 8.0, vmg: 2.1 },
            { twa: 90, speed: 7.9, vmg: 0 },
            { twa: 110, speed: 7.5, vmg: -2.6 },
            { twa: 120, speed: 7.1, vmg: -3.6 },
            { twa: 135, speed: 6.6, vmg: -4.7 },
            { twa: 150, speed: 6.0, vmg: -5.2 },
            { twa: 180, speed: 4.9, vmg: -4.9 },
          ],
        },
      ],
    },
    // Main + Spinnaker (Downwind performance)
    {
      sailConfig: 'Main + Spinnaker',
      description: 'Symmetric spinnaker for deep downwind angles',
      windRange: { min: 6, max: 20 },
      curves: [
        {
          tws: 10,
          points: [
            { twa: 90, speed: 8.5, vmg: 0 },
            { twa: 110, speed: 9.2, vmg: -3.1 },
            { twa: 120, speed: 9.8, vmg: -4.9 },
            { twa: 135, speed: 10.1, vmg: -7.1 },
            { twa: 150, speed: 9.8, vmg: -8.5 },
            { twa: 165, speed: 9.2, vmg: -9.0 },
            { twa: 180, speed: 8.7, vmg: -8.7 },
          ],
        },
        {
          tws: 14,
          points: [
            { twa: 90, speed: 10.2, vmg: 0 },
            { twa: 110, speed: 11.1, vmg: -3.8 },
            { twa: 120, speed: 11.8, vmg: -5.9 },
            { twa: 135, speed: 12.1, vmg: -8.6 },
            { twa: 150, speed: 11.7, vmg: -10.1 },
            { twa: 165, speed: 11.0, vmg: -10.8 },
            { twa: 180, speed: 10.4, vmg: -10.4 },
          ],
        },
        {
          tws: 18,
          points: [
            { twa: 90, speed: 11.5, vmg: 0 },
            { twa: 110, speed: 12.5, vmg: -4.3 },
            { twa: 120, speed: 13.2, vmg: -6.6 },
            { twa: 135, speed: 13.5, vmg: -9.5 },
            { twa: 150, speed: 13.0, vmg: -11.3 },
            { twa: 165, speed: 12.2, vmg: -12.0 },
            { twa: 180, speed: 11.5, vmg: -11.5 },
          ],
        },
      ],
    },
    // Main + Asymmetrical (Reaching spinnaker)
    {
      sailConfig: 'Main + Asymmetrical',
      description: 'Asymmetrical spinnaker for fast reaching',
      windRange: { min: 6, max: 25 },
      curves: [
        {
          tws: 10,
          points: [
            { twa: 60, speed: 8.2, vmg: 4.1 },
            { twa: 75, speed: 9.1, vmg: 2.4 },
            { twa: 90, speed: 9.8, vmg: 0 },
            { twa: 110, speed: 10.5, vmg: -3.6 },
            { twa: 120, speed: 10.8, vmg: -5.4 },
            { twa: 135, speed: 10.4, vmg: -7.4 },
            { twa: 150, speed: 9.5, vmg: -8.2 },
            { twa: 165, speed: 8.4, vmg: -8.2 },
          ],
        },
        {
          tws: 14,
          points: [
            { twa: 60, speed: 9.8, vmg: 4.9 },
            { twa: 75, speed: 10.9, vmg: 2.8 },
            { twa: 90, speed: 11.7, vmg: 0 },
            { twa: 110, speed: 12.5, vmg: -4.3 },
            { twa: 120, speed: 12.9, vmg: -6.5 },
            { twa: 135, speed: 12.4, vmg: -8.8 },
            { twa: 150, speed: 11.3, vmg: -9.8 },
            { twa: 165, speed: 10.0, vmg: -9.8 },
          ],
        },
        {
          tws: 18,
          points: [
            { twa: 60, speed: 11.0, vmg: 5.5 },
            { twa: 75, speed: 12.2, vmg: 3.2 },
            { twa: 90, speed: 13.1, vmg: 0 },
            { twa: 110, speed: 13.9, vmg: -4.8 },
            { twa: 120, speed: 14.3, vmg: -7.2 },
            { twa: 135, speed: 13.7, vmg: -9.7 },
            { twa: 150, speed: 12.5, vmg: -10.8 },
            { twa: 165, speed: 11.0, vmg: -10.8 },
          ],
        },
      ],
    },
    // Code Zero (Light air reacher)
    {
      sailConfig: 'Code Zero',
      description: 'Code zero for light air reaching and close reaching',
      windRange: { min: 3, max: 12 },
      curves: [
        {
          tws: 6,
          points: [
            { twa: 40, speed: 5.0, vmg: 3.8 },
            { twa: 50, speed: 5.8, vmg: 3.7 },
            { twa: 60, speed: 6.4, vmg: 3.2 },
            { twa: 75, speed: 6.8, vmg: 1.8 },
            { twa: 90, speed: 6.9, vmg: 0 },
            { twa: 110, speed: 6.5, vmg: -2.2 },
            { twa: 120, speed: 6.0, vmg: -3.0 },
          ],
        },
        {
          tws: 10,
          points: [
            { twa: 40, speed: 7.2, vmg: 5.5 },
            { twa: 50, speed: 8.3, vmg: 5.3 },
            { twa: 60, speed: 9.1, vmg: 4.6 },
            { twa: 75, speed: 9.7, vmg: 2.5 },
            { twa: 90, speed: 9.9, vmg: 0 },
            { twa: 110, speed: 9.3, vmg: -3.2 },
            { twa: 120, speed: 8.5, vmg: -4.3 },
          ],
        },
      ],
    },
    // Storm Jib + Reefed Main (Heavy weather)
    {
      sailConfig: 'Storm Jib + Reefed Main',
      description: 'Heavy weather configuration with reduced sail area',
      windRange: { min: 25, max: 50 },
      curves: [
        {
          tws: 30,
          points: [
            { twa: 45, speed: 6.5, vmg: 4.6 },
            { twa: 52, speed: 6.8, vmg: 4.2 },
            { twa: 60, speed: 7.2, vmg: 3.6 },
            { twa: 75, speed: 7.5, vmg: 1.9 },
            { twa: 90, speed: 7.4, vmg: 0 },
            { twa: 110, speed: 7.0, vmg: -2.4 },
            { twa: 120, speed: 6.6, vmg: -3.3 },
            { twa: 135, speed: 6.1, vmg: -4.3 },
            { twa: 150, speed: 5.5, vmg: -4.8 },
            { twa: 180, speed: 4.8, vmg: -4.8 },
          ],
        },
        {
          tws: 40,
          points: [
            { twa: 45, speed: 7.2, vmg: 5.1 },
            { twa: 52, speed: 7.5, vmg: 4.6 },
            { twa: 60, speed: 7.9, vmg: 4.0 },
            { twa: 75, speed: 8.2, vmg: 2.1 },
            { twa: 90, speed: 8.1, vmg: 0 },
            { twa: 110, speed: 7.7, vmg: -2.6 },
            { twa: 120, speed: 7.2, vmg: -3.6 },
            { twa: 135, speed: 6.7, vmg: -4.7 },
            { twa: 150, speed: 6.0, vmg: -5.2 },
            { twa: 180, speed: 5.2, vmg: -5.2 },
          ],
        },
      ],
    },
  ],
  createdAt: new Date('2025-01-01'),
  updatedAt: new Date('2025-01-01'),
  isDefault: true,
};

// ---------------------------------------------------------------------------------------
// Polar densification (gap G-11)
//
// Only "Main + Jib" has published curves for 8 wind speeds; the other sail plans have 2-3.
// Missing wind speeds are ESTIMATED: the Main + Jib curve at that wind speed is scaled by the
// sail plan's own speed ratio to Main + Jib, measured from its published curves (interpolated
// across wind speed, held constant outside the published range). Published curves are never
// changed, and estimated curves are flagged with `estimated: true`.
// ---------------------------------------------------------------------------------------

/** Wind speeds each sail plan should cover (8 per configuration). */
export const POLAR_TARGET_TWS: Record<string, number[]> = {
  'Main + Genoa': [6, 8, 10, 12, 14, 16, 18, 20],
  'Main + Spinnaker': [6, 8, 10, 12, 14, 16, 18, 20],
  'Main + Asymmetrical': [6, 8, 10, 12, 14, 16, 18, 20],
  'Code Zero': [4, 5, 6, 7, 8, 9, 10, 12],
  'Storm Jib + Reefed Main': [25, 28, 30, 33, 35, 40, 45, 50],
};

function interpolateByTwa(points: { twa: number; speed: number }[], twa: number): number | null {
  const sorted = [...points].sort((a, b) => a.twa - b.twa);
  if (sorted.length === 0 || twa < sorted[0].twa || twa > sorted[sorted.length - 1].twa) return null;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (twa >= a.twa && twa <= b.twa) {
      const t = b.twa === a.twa ? 0 : (twa - a.twa) / (b.twa - a.twa);
      return a.speed + t * (b.speed - a.speed);
    }
  }
  return sorted[sorted.length - 1].speed;
}

/** Reference speed (Main + Jib) at any wind speed: interpolated, sub-6 kt scaled down, >25 kt held. */
function referenceSpeed(reference: SailPolarData, tws: number, twa: number): number | null {
  const curves = [...reference.curves].sort((a, b) => a.tws - b.tws);
  const lowest = curves[0];
  const highest = curves[curves.length - 1];
  if (tws <= lowest.tws) {
    const v = interpolateByTwa(lowest.points, twa);
    return v === null ? null : v * Math.pow(tws / lowest.tws, 0.85);
  }
  if (tws >= highest.tws) return interpolateByTwa(highest.points, twa);
  for (let i = 0; i < curves.length - 1; i++) {
    const a = curves[i];
    const b = curves[i + 1];
    if (tws >= a.tws && tws <= b.tws) {
      const va = interpolateByTwa(a.points, twa);
      const vb = interpolateByTwa(b.points, twa);
      if (va === null || vb === null) return null;
      return va + ((tws - a.tws) / (b.tws - a.tws)) * (vb - va);
    }
  }
  return null;
}

/**
 * Return a copy of `polar` where every sail configuration listed in `targets` has a curve for
 * each target wind speed. Existing curves are kept unchanged; new ones are marked `estimated`.
 */
export function densifyPolarCurves(
  polar: PolarDiagram,
  targets: Record<string, number[]> = POLAR_TARGET_TWS,
  referenceConfig = 'Main + Jib'
): PolarDiagram {
  const reference = polar.polarData.find((p) => p.sailConfig === referenceConfig);
  if (!reference) return polar;

  const polarData = polar.polarData.map((config) => {
    const wanted = targets[config.sailConfig];
    if (!wanted || config === reference) return config;
    const published = [...config.curves].sort((a, b) => a.tws - b.tws);
    const twas = published[0].points.map((p) => p.twa);

    // speed ratio vs. reference for each published curve and TWA
    const ratioAt = (curve: (typeof published)[number], twa: number) => {
      const own = interpolateByTwa(curve.points, twa);
      const ref = referenceSpeed(reference, curve.tws, twa);
      return own !== null && ref ? own / ref : null;
    };
    const ratio = (tws: number, twa: number): number | null => {
      if (tws <= published[0].tws) return ratioAt(published[0], twa);
      const last = published[published.length - 1];
      if (tws >= last.tws) return ratioAt(last, twa);
      for (let i = 0; i < published.length - 1; i++) {
        const a = published[i];
        const b = published[i + 1];
        if (tws >= a.tws && tws <= b.tws) {
          const ra = ratioAt(a, twa);
          const rb = ratioAt(b, twa);
          if (ra === null || rb === null) return ra ?? rb;
          return ra + ((tws - a.tws) / (b.tws - a.tws)) * (rb - ra);
        }
      }
      return null;
    };

    const existing = new Set(published.map((c) => c.tws));
    const estimated = wanted
      .filter((tws) => !existing.has(tws))
      .map((tws) => ({
        tws,
        estimated: true,
        points: twas
          .map((twa) => {
            const ref = referenceSpeed(reference, tws, twa);
            const r = ratio(tws, twa);
            return ref !== null && r !== null ? { twa, speed: Math.round(ref * r * 10) / 10 } : null;
          })
          .filter((p): p is { twa: number; speed: number } => p !== null),
      }))
      .filter((c) => c.points.length > 0);

    return { ...config, curves: [...config.curves, ...estimated].sort((a, b) => a.tws - b.tws) };
  });

  return { ...polar, polarData };
}

// Apply to the factory polar so every sail plan covers 8 wind speeds
LAGOON_440_POLAR.polarData = densifyPolarCurves(LAGOON_440_POLAR).polarData;
LAGOON_440_POLAR.description =
  (LAGOON_440_POLAR.description || '') +
  ' Curves flagged "estimated" are derived from the Main + Jib polar using each sail plan\'s published speed ratios.';

/**
 * Lagoon 440 Factory Recommended Reefing Points
 * Based on manufacturer guidelines for safe sail reduction
 *
 * Main Sail: 54 m² full area
 *   - 1st reef at 15 kts TWS → ~43 m² (80% area)
 *   - 2nd reef at 20 kts TWS → ~32 m² (60% area)
 *   - 3rd reef (deep) at 25 kts TWS → ~24 m² (45% area)
 *   - Storm trysail at 35+ kts TWS
 *
 * Headsail (Jib 49 m²):
 *   - Full jib: 0-18 kts TWS
 *   - 1st reef (75%) at 18 kts TWS → ~37 m²
 *   - 2nd reef (50%) at 22 kts TWS → ~25 m²
 *   - Storm jib at 30+ kts TWS → ~15 m²
 */
export interface ReefingPoint {
  windSpeedMin: number; // TWS lower threshold (knots)
  windSpeedMax: number; // TWS upper threshold (knots)
  reefLevel: number;    // 0 = full, 1 = 1st reef, 2 = 2nd reef, 3 = deep reef
  sailAreaPercent: number; // Percentage of full sail area
  label: string;
  description: string;
}

export const LAGOON_440_MAIN_REEFING: ReefingPoint[] = [
  { windSpeedMin: 0,  windSpeedMax: 15, reefLevel: 0, sailAreaPercent: 100, label: 'Full Main', description: 'Full mainsail – 54 m²' },
  { windSpeedMin: 15, windSpeedMax: 20, reefLevel: 1, sailAreaPercent: 80,  label: '1st Reef Main', description: '1st reef mainsail – ~43 m² (80%)' },
  { windSpeedMin: 20, windSpeedMax: 25, reefLevel: 2, sailAreaPercent: 60,  label: '2nd Reef Main', description: '2nd reef mainsail – ~32 m² (60%)' },
  { windSpeedMin: 25, windSpeedMax: 35, reefLevel: 3, sailAreaPercent: 45,  label: 'Deep Reef Main', description: '3rd reef (deep) mainsail – ~24 m² (45%)' },
  { windSpeedMin: 35, windSpeedMax: 999, reefLevel: 3, sailAreaPercent: 0,  label: 'Storm Trysail', description: 'Storm trysail or bare poles' },
];

export const LAGOON_440_HEADSAIL_REEFING: ReefingPoint[] = [
  { windSpeedMin: 0,  windSpeedMax: 18, reefLevel: 0, sailAreaPercent: 100, label: 'Full Jib', description: 'Full jib – 49 m²' },
  { windSpeedMin: 18, windSpeedMax: 22, reefLevel: 1, sailAreaPercent: 75,  label: 'Reefed Jib', description: 'Reefed jib – ~37 m² (75%)' },
  { windSpeedMin: 22, windSpeedMax: 30, reefLevel: 2, sailAreaPercent: 50,  label: 'Heavy Reef Jib', description: 'Heavily reefed jib – ~25 m² (50%)' },
  { windSpeedMin: 30, windSpeedMax: 999, reefLevel: 3, sailAreaPercent: 0,  label: 'Storm Jib', description: 'Storm jib – ~15 m²' },
];

/**
 * Get the recommended reefing for a given wind speed
 */
export function getReefingRecommendation(windSpeed: number): {
  mainReef: ReefingPoint;
  headsailReef: ReefingPoint;
  reefingAdvice: string;
} {
  const mainReef = LAGOON_440_MAIN_REEFING.find(
    r => windSpeed >= r.windSpeedMin && windSpeed < r.windSpeedMax
  ) || LAGOON_440_MAIN_REEFING[LAGOON_440_MAIN_REEFING.length - 1];

  const headsailReef = LAGOON_440_HEADSAIL_REEFING.find(
    r => windSpeed >= r.windSpeedMin && windSpeed < r.windSpeedMax
  ) || LAGOON_440_HEADSAIL_REEFING[LAGOON_440_HEADSAIL_REEFING.length - 1];

  let reefingAdvice = `${mainReef.label} + ${headsailReef.label}`;
  if (mainReef.reefLevel > 0 || headsailReef.reefLevel > 0) {
    reefingAdvice += ` (${windSpeed.toFixed(0)} kts TWS)`;
  }

  return { mainReef, headsailReef, reefingAdvice };
}

/**
 * Get speed from polar for given conditions
 */
export function getSpeedFromPolar(
  polar: PolarDiagram,
  tws: number,
  twa: number,
  sailConfig?: string
): number {
  // Normalize TWA to 0-180 range
  const normalizedTWA = twa > 180 ? 360 - twa : twa;

  // Find matching sail configuration or use first one
  let polarData = polar.polarData[0];
  if (sailConfig) {
    const match = polar.polarData.find((pd) => pd.sailConfig === sailConfig);
    if (match) polarData = match;
  }

  // Find closest wind speed curves
  const curves = polarData.curves.sort((a, b) => a.tws - b.tws);
  let lowerCurve = curves[0];
  let upperCurve = curves[curves.length - 1];

  for (let i = 0; i < curves.length - 1; i++) {
    if (tws >= curves[i].tws && tws <= curves[i + 1].tws) {
      lowerCurve = curves[i];
      upperCurve = curves[i + 1];
      break;
    }
  }

  // Interpolate between curves
  const weight = (tws - lowerCurve.tws) / (upperCurve.tws - lowerCurve.tws || 1);

  // Get speeds at TWA from both curves
  const lowerSpeed = interpolateSpeed(lowerCurve, normalizedTWA);
  const upperSpeed = interpolateSpeed(upperCurve, normalizedTWA);

  // Interpolate between the two speeds
  return lowerSpeed + (upperSpeed - lowerSpeed) * weight;
}

/**
 * Interpolate speed for a given TWA within a curve
 */
function interpolateSpeed(curve: any, twa: number): number {
  const points = curve.points.sort((a: any, b: any) => a.twa - b.twa);

  // Find surrounding points
  let lowerPoint = points[0];
  let upperPoint = points[points.length - 1];

  for (let i = 0; i < points.length - 1; i++) {
    if (twa >= points[i].twa && twa <= points[i + 1].twa) {
      lowerPoint = points[i];
      upperPoint = points[i + 1];
      break;
    }
  }

  // Linear interpolation
  const weight = (twa - lowerPoint.twa) / (upperPoint.twa - lowerPoint.twa || 1);
  return lowerPoint.speed + (upperPoint.speed - lowerPoint.speed) * weight;
}

/**
 * Calculate VMG (Velocity Made Good)
 */
export function calculateVMG(speed: number, twa: number): number {
  const twaRad = (twa * Math.PI) / 180;
  return speed * Math.cos(twaRad);
}

/**
 * Find optimal VMG angles
 */
export function findOptimalVMG(
  polar: PolarDiagram,
  tws: number,
  sailConfig?: string
): { upwind: { twa: number; speed: number; vmg: number }; downwind: { twa: number; speed: number; vmg: number } } {
  let bestUpwindVMG = -Infinity;
  let bestDownwindVMG = Infinity;
  let upwindResult = { twa: 45, speed: 0, vmg: 0 };
  let downwindResult = { twa: 135, speed: 0, vmg: 0 };

  // Check angles from 30 to 180 degrees
  for (let twa = 30; twa <= 180; twa += 1) {
    const speed = getSpeedFromPolar(polar, tws, twa, sailConfig);
    const vmg = calculateVMG(speed, twa);

    // Upwind (positive VMG, TWA < 90)
    if (twa < 90 && vmg > bestUpwindVMG) {
      bestUpwindVMG = vmg;
      upwindResult = { twa, speed, vmg };
    }

    // Downwind (negative VMG, TWA > 90)
    if (twa > 90 && vmg < bestDownwindVMG) {
      bestDownwindVMG = vmg;
      downwindResult = { twa, speed, vmg: Math.abs(vmg) };
    }
  }

  return { upwind: upwindResult, downwind: downwindResult };
}
