/**
 * Plan B (bail-out / alternate) ports for a passage (G-25): parse them from text, and find the
 * nearest one from any position, so storm alerts and the waypoint list can say where to run to.
 */
import { GPSCoordinates, PlanBDistance, PlanBPort } from '../types/sailing';
import { calculateBearing, calculateDistance } from './sailingCalculations';
import { parseCoordinates } from './coordinateParser';

export const MAX_PLAN_B_PORTS = 10;

export interface PlanBParseResult {
  ports: PlanBPort[];
  /** Lines that could not be read (no name or no valid position) */
  invalid: string[];
}

/**
 * One port per line: "Name; position" or "Name, lat, lon", optionally followed by "; note".
 * The position can be any format the app accepts elsewhere (decimal, degrees-minutes, Plus Code).
 * Examples:
 *   Helsingør; 56.0389, 12.6136
 *   Gothenburg (Långedrag); 57°40.2'N 11°51.0'E; fuel and repairs
 *   Skagen, 57.718, 10.594
 */
export function parsePlanBPorts(text: string): PlanBParseResult {
  const ports: PlanBPort[] = [];
  const invalid: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let name = '';
    let position = '';
    let note: string | undefined;
    if (line.includes(';')) {
      const parts = line.split(';').map((p) => p.trim());
      name = parts[0];
      position = parts[1] ?? '';
      note = parts.slice(2).join('; ') || undefined;
    } else {
      // "Name, lat, lon": the name is everything before the first number-like field
      const m = line.match(/^([^,]*?[^\d\s,.+-][^,]*?)\s*,\s*(.+)$/);
      if (m) {
        name = m[1].trim();
        position = m[2].trim();
      }
    }
    const coords = position ? parseCoordinates(position) : null;
    if (!name || !coords) {
      invalid.push(line);
      continue;
    }
    if (ports.length < MAX_PLAN_B_PORTS) {
      ports.push({ name: name.slice(0, 80), latitude: coords.latitude, longitude: coords.longitude, ...(note ? { note: note.slice(0, 200) } : {}) });
    }
  }
  return { ports, invalid };
}

/** Text form of ports, the inverse of parsePlanBPorts. */
export function formatPlanBPorts(ports: PlanBPort[]): string {
  return ports
    .map((p) => `${p.name}; ${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}${p.note ? `; ${p.note}` : ''}`)
    .join('\n');
}

/** Distance and bearing to every port, nearest first. */
export function planBDistances(position: GPSCoordinates, ports: PlanBPort[] | undefined): PlanBDistance[] {
  if (!ports || ports.length === 0) return [];
  return ports
    .map((p) => {
      const target = { latitude: p.latitude, longitude: p.longitude };
      return {
        name: p.name,
        distanceNm: Math.round(calculateDistance(position, target) * 10) / 10,
        bearing: Math.round(calculateBearing(position, target)) % 360,
      };
    })
    .sort((a, b) => a.distanceNm - b.distanceNm);
}

export function nearestPlanB(position: GPSCoordinates, ports: PlanBPort[] | undefined): PlanBDistance | undefined {
  return planBDistances(position, ports)[0];
}

export function describePlanB(d: PlanBDistance): string {
  return `${d.name}: ${d.distanceNm.toFixed(1)} nm, bearing ${String(d.bearing).padStart(3, '0')}°T`;
}
