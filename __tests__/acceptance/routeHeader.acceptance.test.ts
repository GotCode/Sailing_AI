/**
 * v3.1.4 Route Review & Edit: departure and arrival on the same line.
 */
import * as fs from 'fs';
import * as path from 'path';
import { departureArrivalLine } from '../../src/utils/routeHeader';

const iso = (d: Date) => d.toISOString();

describe('v3.1.4 Route Review & Edit header and Profile copyright', () => {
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

  it('AT-V314-05 the Profile tab shows the current copyright, the same as Settings → About', () => {
    const { COPYRIGHT_TEXT } = require('../../src/data/disclaimer');
    expect(COPYRIGHT_TEXT).toContain('2025,2026');
    const profile = fs.readFileSync(path.join(__dirname, '../../src/screens/ProfileScreen.tsx'), 'utf8');
    expect(profile).toContain('{COPYRIGHT_TEXT}');
    expect(profile).toContain('testID="profile-copyright"');
    expect(profile).not.toContain('© 2025 Sailing AI. All rights reserved.');
  });

  it('AT-V314-06 the Sailing tab has no Simulation button at the top; the simulation runs from Route Map', () => {
    const sailing = fs.readFileSync(path.join(__dirname, '../../src/screens/SailingScreenEnhanced.tsx'), 'utf8');
    expect(sailing).not.toContain('accessibilityLabel={simulationRunning ? "Stop simulation" : "Start route simulation"}');
    expect(sailing).not.toContain("'Stop Sim' : 'Simulation'");
    expect(sailing).toContain('onStartSimulation={loadSimulationRoute}'); // still on Route Map
    const map = fs.readFileSync(path.join(__dirname, '../../src/components/RouteMapView.tsx'), 'utf8');
    expect(map).toContain('Run Simulation');
  });
});
