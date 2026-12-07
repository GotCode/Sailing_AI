/**
 * Polar import from CSV / text tables (G-23), and a sample table to start from.
 *
 * Accepted layouts (comma, semicolon or tab separated; with ';' or tab, decimal commas are fine):
 *  - Matrix, TWA rows x TWS columns (this app's CSV export, Expedition "twa/tws", most sail-maker
 *    tables):          TWA,6,8,10,12
 *                      45,5.2,6.0,6.5,7.0
 *  - Matrix, TWS rows x TWA columns (detected when the header values go above 40, i.e. are
 *    angles):          TWS,45,60,90,120,150
 *                      10,7.2,8.0,8.6,8.1,6.9
 *  - Long, one point per row with named columns in any order (TWS / TWA or Angle / Speed or BSP):
 *                      TWS,Angle,Speed
 *                      10,45,7.2
 * Lines before the header (e.g. "Polar Diagram: …" in the app's own export), blank lines and
 * lines starting with '#' are ignored. Empty or zero cells (no data) are skipped.
 */
import { PolarCurve, PolarDiagram } from '../types/polar';
import { LAGOON_440_POLAR } from '../data/lagoon440Polar';

export interface PolarCsvOptions {
  name?: string;
  /** Sail configuration the table is for (default "Main + Jib") */
  sailConfig?: string;
  /** Boat dimensions and sail areas are not in a CSV: taken from this polar (default: factory Lagoon 440) */
  base?: PolarDiagram;
}

export interface PolarCsvResult {
  polar: PolarDiagram;
  points: number;
  warnings: string[];
}

export class PolarCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolarCsvError';
  }
}

const MAX_TWA = 180;
const MAX_TWS = 80;
const MAX_SPEED = 60;

function splitLine(line: string, delimiter: string): string[] {
  return line.split(delimiter).map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
}

function chooseDelimiter(line: string): string {
  const counts = [',', ';', '\t'].map((d) => ({ d, n: line.split(d).length }));
  counts.sort((a, b) => b.n - a.n);
  if (counts[0].n > 1) return counts[0].d;
  return /\s+/.test(line.trim()) ? ' ' : ',';
}

function toNumber(cell: string | undefined, decimalComma: boolean): number | null {
  if (cell === undefined) return null;
  const c = (decimalComma ? cell.replace(',', '.') : cell).replace(/[°kn\s]+$/i, '');
  if (c === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(c)) return null;
  return parseFloat(c);
}

function isHeaderLabel(cell: string): boolean {
  return /^(twa|tws|angle|wind|bsp|speed|v)\b|^twa\s*[\\/]\s*tws|^tws\s*[\\/]\s*twa/i.test(cell.trim());
}

/** Points grouped by TWS into curves sorted by TWA. */
function toCurves(points: { tws: number; twa: number; speed: number }[]): PolarCurve[] {
  const byTws = new Map<number, Map<number, number>>();
  for (const p of points) {
    const curve = byTws.get(p.tws) ?? new Map<number, number>();
    curve.set(p.twa, p.speed); // a repeated point keeps the last value
    byTws.set(p.tws, curve);
  }
  return [...byTws.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([tws, pts]) => ({
      tws,
      points: [...pts.entries()].sort((a, b) => a[0] - b[0]).map(([twa, speed]) => ({ twa, speed: Math.round(speed * 100) / 100 })),
    }));
}

export function importPolarFromCSV(text: string, options: PolarCsvOptions = {}): PolarCsvResult {
  const warnings: string[] = [];
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));

  // Header: the first line whose first cell is a label, followed by at least one more cell
  let headerIdx = -1;
  let delimiter = ',';
  for (let i = 0; i < lines.length; i++) {
    const d = chooseDelimiter(lines[i]);
    const cells = splitLine(lines[i], d === ' ' ? ' ' : d).filter((c) => c !== '' || d !== ' ');
    if (cells.length >= 2 && isHeaderLabel(cells[0])) {
      headerIdx = i;
      delimiter = d;
      break;
    }
  }
  if (headerIdx < 0) {
    throw new PolarCsvError('No header row found. The first column should be headed TWA (or TWS / Angle / Speed); see the sample table.');
  }
  const split = (l: string) => (delimiter === ' ' ? l.trim().split(/\s+/) : splitLine(l, delimiter));
  const decimalComma = delimiter !== ',';
  const header = split(lines[headerIdx]);
  const rows = lines.slice(headerIdx + 1).map(split);

  const points: { tws: number; twa: number; speed: number }[] = [];
  const lower = header.map((h) => h.toLowerCase());
  const col = (re: RegExp) => lower.findIndex((h) => re.test(h));
  const twsCol = col(/^tws$|true wind speed|^wind ?speed$/);
  const twaCol = col(/^twa$|^angle$|true wind angle|^wind ?angle$/);
  const speedCol = col(/^speed$|^bsp$|boat ?speed|^stw$|^v$|^vs$/);

  if (twsCol >= 0 && twaCol >= 0 && speedCol >= 0) {
    // Long format
    rows.forEach((r, i) => {
      const tws = toNumber(r[twsCol], decimalComma);
      const twa = toNumber(r[twaCol], decimalComma);
      const speed = toNumber(r[speedCol], decimalComma);
      if (tws === null || twa === null || speed === null) {
        warnings.push(`Row ${headerIdx + i + 2} skipped: not three numbers`);
        return;
      }
      points.push({ tws, twa, speed });
    });
  } else {
    // Matrix
    const columnValues = header.slice(1).map((h) => toNumber(h, decimalComma));
    if (columnValues.some((v) => v === null)) {
      throw new PolarCsvError('Header values after the first column must all be numbers (wind speeds or angles).');
    }
    const cols = columnValues as number[];
    const first = lower[0];
    // Rows are TWS when the header says so explicitly ("tws/twa"), or the columns are angles (> 40)
    const rowsAreTws = /^tws\s*[\\/]\s*twa/.test(first) || (Math.max(...cols) > 40 && !/^twa\s*[\\/]/.test(first));
    rows.forEach((r, i) => {
      const rowValue = toNumber(r[0], decimalComma);
      if (rowValue === null) {
        warnings.push(`Row ${headerIdx + i + 2} skipped: first cell is not a number`);
        return;
      }
      cols.forEach((c, k) => {
        const speed = toNumber(r[k + 1], decimalComma);
        if (speed === null || speed <= 0) return; // no data
        points.push(rowsAreTws ? { tws: rowValue, twa: c, speed } : { tws: c, twa: rowValue, speed });
      });
    });
  }

  // Validate ranges
  const valid = points.filter((p) => {
    const ok = p.twa >= 0 && p.twa <= MAX_TWA && p.tws > 0 && p.tws <= MAX_TWS && p.speed > 0 && p.speed <= MAX_SPEED;
    if (!ok) warnings.push(`Point TWS ${p.tws} / TWA ${p.twa} / ${p.speed} kn ignored: out of range`);
    return ok;
  });
  const curves = toCurves(valid).filter((c) => {
    if (c.points.length < 2) {
      warnings.push(`TWS ${c.tws} kn ignored: needs at least two angles`);
      return false;
    }
    return true;
  });
  if (curves.length === 0) {
    throw new PolarCsvError('No usable polar data: each wind speed needs boat speeds at two or more angles.');
  }

  const base = options.base ?? LAGOON_440_POLAR;
  const name = (options.name ?? 'Imported polar').trim().slice(0, 100) || 'Imported polar';
  const sailConfig = (options.sailConfig ?? 'Main + Jib').trim() || 'Main + Jib';
  const now = new Date();
  const polar: PolarDiagram = {
    id: `imported-${now.getTime()}`,
    name,
    boatType: base.boatType,
    boatModel: name,
    description: `Imported from a CSV table (${curves.length} wind speeds). Boat dimensions are from ${base.name}.`,
    length: base.length,
    beam: base.beam,
    displacement: base.displacement,
    sailArea: { ...base.sailArea },
    polarData: [
      {
        sailConfig,
        description: 'Imported from CSV',
        curves,
        windRange: { min: curves[0].tws, max: curves[curves.length - 1].tws },
      },
    ],
    createdAt: now,
    updatedAt: now,
    isDefault: false,
  };
  return { polar, points: valid.length, warnings };
}

/**
 * Import a polar file by content: JSON (this app's export) or a CSV / text table.
 */
export function importPolarText(text: string, options: PolarCsvOptions = {}): PolarCsvResult {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    let polar: PolarDiagram;
    try {
      polar = JSON.parse(trimmed);
    } catch (e) {
      throw new PolarCsvError(`Not valid JSON: ${(e as Error).message}`);
    }
    if (!polar?.name || !Array.isArray(polar.polarData) || polar.polarData.length === 0) {
      throw new PolarCsvError('The JSON file is not a polar diagram (needs name and polarData).');
    }
    polar.createdAt = new Date(polar.createdAt ?? Date.now());
    polar.updatedAt = new Date(polar.updatedAt ?? Date.now());
    const points = polar.polarData.reduce((n, pd) => n + pd.curves.reduce((m, c) => m + c.points.length, 0), 0);
    return { polar, points, warnings: [] };
  }
  return importPolarFromCSV(text, options);
}

/** A sample table to fill in (TWA rows x TWS columns, a 40-45 ft cruising catamaran). */
export const SAMPLE_POLAR_CSV = [
  '# Sample polar: true wind angle (rows) x true wind speed in knots (columns), boat speed in knots.',
  '# Replace the numbers with your boat\'s polar; leave a cell empty where you have no data.',
  'TWA,6,8,10,12,14,16,18,20',
  '30,3.2,4.0,4.6,5.0,5.2,5.3,5.3,5.2',
  '45,4.6,5.6,6.3,6.8,7.1,7.3,7.3,7.2',
  '60,5.5,6.6,7.4,8.0,8.4,8.6,8.7,8.6',
  '90,6.0,7.2,8.1,8.7,9.1,9.4,9.5,9.4',
  '120,5.7,6.9,7.9,8.6,9.0,9.3,9.4,9.3',
  '150,4.5,5.6,6.6,7.4,8.0,8.4,8.6,8.6',
  '180,3.6,4.6,5.5,6.3,6.9,7.4,7.7,7.8',
].join('\n');
