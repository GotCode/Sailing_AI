/**
 * v3.1.4 Route Review & Edit: departure and arrival on the same line.
 */
import * as fs from 'fs';
import * as path from 'path';
import { departureArrivalLine } from '../../src/utils/routeHeader';

const iso = (d: Date) => d.toISOString();

describe('Route Review & Edit header (v3.1.4)', () => {
  it('AT-V314-03 departure and arrival are shown on one line', () => {
    expect(departureArrivalLine('2026-12-09T13:19:34Z', new Date('2026-12-11T17:19:19Z'), iso)).toBe(
      'Departure: 2026-12-09T13:19:34.000Z · Arrival: 2026-12-11T17:19:19.000Z'
    );
    expect(departureArrivalLine('2026-12-09T13:19:34Z', undefined, iso)).toBe('Departure: 2026-12-09T13:19:34.000Z');
    expect(departureArrivalLine(null, '2026-12-11T17:19:19Z', iso)).toBe('Arrival: 2026-12-11T17:19:19.000Z');
    expect(departureArrivalLine(undefined, 'not a date', iso)).toBeNull();
    const screen = fs.readFileSync(path.join(__dirname, '../../src/screens/RouteScreenEnhanced.tsx'), 'utf8');
    expect(screen).toContain('testID="route-departure-arrival"');
    expect(screen).not.toMatch(/>\s*Arrival: \{new Date/);
  });
});
