/**
 * v3.1.3 Passage tab:
 *  - the auto-created passage plan is shown once (the bottom "Active passage" copy is gone);
 *  - each plan has a "Server agent: new NOAA forecast" checkbox: ticked, the server tracks the
 *    passage with the NOAA GRIB settings from its departure time.
 */
import * as fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { needsRegistration, serverTrackingState } from '../../src/utils/serverTracking';
import { addPlannedPassage, listPlannedPassages, resetPlannedPassagesForTests, updatePlannedPassage } from '../../src/services/plannedPassages';
import { agentPassageBody } from '../../src/services/passageAgentClient';
import { DEFAULT_NOAA_GRIB_SETTINGS } from '../../src/services/noaaGribSettings';
import { Route } from '../../src/types/sailing';
import { waypoint } from './fixtures';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const when = (iso?: string) => `@${iso}`;
const base = { checked: false, signedIn: true, serverRefresh: true, status: null, routeId: 'r1' };

function route(id: string, departure = '2026-12-20T08:00:00Z'): Route {
  const now = new Date('2026-12-09T00:00:00Z');
  return {
    id,
    name: `Passage ${id}`,
    waypoints: [waypoint('a', 'A', 55.7, 12.6, 1), waypoint('b', 'B', 59.9, 10.7, 2)],
    createdAt: now,
    updatedAt: now,
    passagePlan: { departure: new Date(departure), eta: new Date('2026-12-22T08:00:00Z'), passageHours: 48 } as any,
  };
}

describe('v3.1.3 Passage Plan', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetPlannedPassagesForTests();
  });

  it('AT-V313-01 the passage plan is shown once: no bottom "Active passage" copy next to a new plan', () => {
    const s = read('src/screens/PassageScreen.tsx');
    expect(s).not.toContain('{active && !latestIsActive ? (\n                  <GroupBox');
    expect(s.replace(/\r\n/g, '\n')).not.toMatch(/\{active && !latestIsActive \? \(\s*<GroupBox/);
    expect(s).toContain('{!latest && active ? ('); // shown only when there is no new plan at all
    expect(s).toContain('testID="other-active-passage"'); // a one-line note instead
    expect((s.match(/<PassagePlanSummaryCard/g) ?? []).length).toBe(2); // the plan, or the lone active passage
  });

  it('AT-V313-02 each plan has the "Server agent: new NOAA forecast" checkbox, kept with the plan', async () => {
    const s = read('src/screens/PassageScreen.tsx');
    expect(s).toContain('<PassageAgentPanel route={latest} onRouteChange={saveRoute} />');
    const panel = read('src/components/PassageAgentPanel.tsx');
    expect(panel).toContain('accessibilityRole="checkbox"');
    expect(panel).toContain('accessibilityLabel="Server agent: new NOAA forecast"');
    expect(panel).toContain('agentPassageBody(route, await loadNoaaGribSettings())'); // the NOAA configuration
    expect(panel).toContain('stopAgentPassage()');
    // The tick is saved on the plan, in place
    await addPlannedPassage(route('r1'));
    await addPlannedPassage(route('r2'));
    await updatePlannedPassage({ ...route('r1'), serverNoaaTracking: true });
    const list = await listPlannedPassages();
    expect(list.map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(list[1].serverNoaaTracking).toBe(true);
    // Make Active Passage registers with the server only when the plan is ticked
    expect(s).toContain('if (withChecklist.serverNoaaTracking && agentAvailable()) {');
  });

  it('AT-V313-03 the server gets the passage departure and the NOAA GRIB settings', () => {
    const body = agentPassageBody(route('r1'), { ...DEFAULT_NOAA_GRIB_SETTINGS, resolution: '0p50' }, new Date('2026-12-09T00:00:00Z'));
    expect(body.departure).toBe('2026-12-20T08:00:00.000Z');
    expect(body.resolution).toBe('0p50');
    expect(body.variables).toContain('wind');
  });

  it('AT-V313-04 the checkbox explains its state', () => {
    // Always tickable: not signed in / offline, the tick is saved with the plan
    expect(serverTrackingState({ ...base, signedIn: false }).canToggle).toBe(true);
    expect(serverTrackingState({ ...base, signedIn: false, checked: true }).message(when)).toContain('Saved with this plan');
    expect(serverTrackingState({ ...base, serverRefresh: false }).canToggle).toBe(true);
    expect(serverTrackingState({ ...base, serverRefresh: false, checked: true }).message(when)).toContain('is off in Settings → NOAA GRIB');
    const waiting = serverTrackingState({ ...base, checked: true, status: { registered: true, routeId: 'r1', waitingForDeparture: true, nextGribAt: 'DEP' } });
    expect(waiting.tracking).toBe(true);
    expect(waiting.message(when)).toBe('Tracking starts at departure, @DEP, then a new NOAA GRIB every 24 hours.');
    const running = serverTrackingState({ ...base, checked: true, status: { registered: true, routeId: 'r1', lastGribCycle: '2026-12-20T06Z', nextGribAt: 'N' } });
    expect(running.message(when)).toContain('The server is tracking this passage · NOAA GRIB 2026-12-20T06Z · next @N');
    const other = serverTrackingState({ ...base, checked: true, status: { registered: true, routeId: 'r9', name: 'Old trip' } });
    expect(other).toMatchObject({ tracking: false, warning: true });
    expect(serverTrackingState({ ...base, status: { registered: true, routeId: 'r9', name: 'Old trip' } }).message(when)).toContain('replaces the server’s tracking of "Old trip"');
    expect(serverTrackingState({ ...base, checked: true, status: { registered: false } }).warning).toBe(true);
    expect(serverTrackingState({ ...base, checked: true }).message(when)).toContain('cannot be reached');
  });

  it('AT-V313-06 safety: a clear warning whenever the server is not tracking the passage, with the reason', () => {
    // Ticked, no server running
    const none = serverTrackingState({ ...base, checked: true, signedIn: false, serverReachable: false, serverHost: 'localhost:3000' });
    expect(none.alert?.level).toBe('danger');
    expect(none.alert?.text).toContain('The server is NOT tracking this passage. No Sailing AI server answers at localhost:3000');
    expect(none.alert?.text).toContain('check the forecast yourself');
    // Not ticked, but no server: server tracking is not available
    expect(serverTrackingState({ ...base, signedIn: false, serverReachable: false }).alert?.level).toBe('caution');
    expect(serverTrackingState({ ...base, demo: true }).alert?.text).toContain('demo mode');
    expect(serverTrackingState({ ...base, signedIn: false, serverReachable: true }).alert?.text).toContain('not signed in');
    expect(serverTrackingState({ ...base, checked: true }).alert?.text).toContain('cannot be reached'); // signed in, no answer
    expect(serverTrackingState({ ...base, checked: true, status: { registered: true, routeId: 'r9' } }).alert?.level).toBe('danger');
    expect(serverTrackingState({ ...base, checked: true, serverRefresh: false, status: { registered: true, routeId: 'r1' } }).alert?.text).toContain('is off in Settings');
    // Tracking: no warning; server fine and unticked: no warning
    expect(serverTrackingState({ ...base, checked: true, serverReachable: true, status: { registered: true, routeId: 'r1' } }).alert).toBeNull();
    expect(serverTrackingState({ ...base, serverReachable: true, status: { registered: false } }).alert).toBeNull();
    const panel = read('src/components/PassageAgentPanel.tsx');
    expect(panel).toContain('testID="server-tracking-alert"');
    expect(panel).toContain('accessibilityRole="alert"');
    expect(read('src/screens/PassageScreen.tsx')).toContain('Active passage is NOT tracked by the server');
  });

  it('AT-V313-05 a plan ticked offline is sent to the server once signed in; another passage is not replaced silently', () => {
    expect(needsRegistration({ ...base, checked: true, status: { registered: false } })).toBe(true);
    expect(needsRegistration({ ...base, checked: true, signedIn: false, status: null })).toBe(false);
    expect(needsRegistration({ ...base, checked: true, status: null })).toBe(false); // server not reachable yet
    expect(needsRegistration({ ...base, checked: true, status: { registered: true, routeId: 'r9' } })).toBe(false);
    expect(needsRegistration({ ...base, checked: false, status: { registered: false } })).toBe(false);
    const panel = read('src/components/PassageAgentPanel.tsx');
    expect(panel).toContain('if (on && !agentAvailable()) {');
  });
});
