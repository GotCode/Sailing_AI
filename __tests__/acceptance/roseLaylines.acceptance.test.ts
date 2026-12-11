/**
 * v3.1.4 wind rose laylines, as on B&G SailSteer:
 *  - dashed lines: the course to steer now at the target TWA on each tack (green starboard =
 *    wind over the right side, red port), drawn on top of the boat;
 *  - shaded sectors around them: from the layline at the biggest recent header to the one at
 *    the biggest recent lift within the wind history window;
 *  - target TWA from the polar or manual angles; tide correction from the forecast tide or the
 *    live COG/SOG against heading and boat speed.
 */
import * as fs from 'fs';
import * as path from 'path';
import { currentFromMotion, diff, windRoseModel, windWindow } from '../../src/utils/windRose';
import { DEFAULT_LAYLINE_SETTINGS, loadLaylineSettings, normalizeLaylineSettings, saveLaylineSettings } from '../../src/services/windRoseSettings';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const targets = { upwind: 45, downwind: 150 };
const base = { heading: 315, twd: 0, tws: 12, boatSpeed: 6, bearingToWaypoint: 0, targets };

describe('Wind rose laylines', () => {
  it('AT-V314-24 dashed laylines: TWD ± target TWA; green starboard (wind over the right side), red port', () => {
    const m = windRoseModel({ ...base, tideCorrection: false });
    expect(m.laylines.starboard).toBe(315); // TWD 000 - 45: the wind comes over the starboard side
    expect(m.laylines.port).toBe(45); // TWD 000 + 45
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("dashed('starboard', COLORS.starboard");
    expect(rose).toContain("dashed('port', COLORS.port");
    expect(rose).toContain("port: '#E53935'"); // red
    expect(rose).toContain("starboard: '#2E9E44'"); // green
  });

  it('AT-V314-25 the dashed laylines are drawn on top of the boat; the sectors under it', () => {
    const rose = read('src/components/SailingRose.tsx');
    const sectors = rose.indexOf("{wedge('port'");
    const boat = rose.indexOf('<G testID="rose-catamaran">');
    const lines = rose.indexOf("{dashed('port'");
    expect(sectors).toBeGreaterThan(0);
    expect(boat).toBeGreaterThan(sectors);
    expect(lines).toBeGreaterThan(boat); // later in the SVG = on top
    expect(lines).toBeGreaterThan(rose.indexOf('<G testID="rose-monohull">'));
    expect(rose).toContain('stroke="#FFFFFF" strokeWidth={4.5} strokeDasharray="7,4"'); // white edge on the picture
  });

  it('AT-V314-26 each sector runs from the layline at the biggest header to the one at the biggest lift, around the layline now', () => {
    // Wind oscillating 350..015 (now 000): mean 001, biggest shifts -11° / +14°
    const m = windRoseModel({ ...base, windHistory: [350, 0, 15, 5, 355], tideCorrection: false });
    for (const side of ['port', 'starboard'] as const) {
      const [lo, hi] = m.layLimits[side];
      const now = m.laylines[side];
      expect(diff(now, lo)).toBeGreaterThan(0); // the dashed line is inside the sector
      expect(diff(hi, now)).toBeGreaterThan(0);
      expect(diff(hi, lo)).toBe(25); // the whole recent range of the wind: 25°
    }
    expect(m.layLimits.starboard).toEqual([304, 329]); // (000-11)-45 .. (000+14)-45
    expect(m.layLimits.port).toEqual([34, 59]);
    // The wind now is the most veered of the window (steady veer 340 → 010): the layline now is
    // still inside its sector, not on an edge
    const veer = windRoseModel({ ...base, twd: 10, windHistory: [340, 350, 0, 10], tideCorrection: false });
    for (const side of ['port', 'starboard'] as const) {
      const [lo, hi] = veer.layLimits[side];
      expect(diff(veer.laylines[side], lo)).toBeGreaterThanOrEqual(10);
      expect(diff(hi, veer.laylines[side])).toBeGreaterThanOrEqual(10);
    }
    expect(read('src/components/SailingRose.tsx')).toContain('Math.min(-3,');
  });

  it('AT-V314-27 target TWA from the polar or manual angles; the wind history window in minutes', async () => {
    expect(DEFAULT_LAYLINE_SETTINGS).toMatchObject({ targetSource: 'polar', historyMinutes: 10, tideCorrection: true });
    expect(normalizeLaylineSettings({ targetSource: 'manual', manualUpwind: 10, manualDownwind: 999, historyMinutes: 7 })).toMatchObject({
      targetSource: 'manual',
      manualUpwind: 25,
      manualDownwind: 180,
      historyMinutes: 10, // not an option: the default
    });
    await saveLaylineSettings({ targetSource: 'manual', manualUpwind: 40, historyMinutes: 20 });
    expect(await loadLaylineSettings()).toMatchObject({ targetSource: 'manual', manualUpwind: 40, historyMinutes: 20 });
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("layS.targetSource === 'manual'");
    expect(rose).toContain('windWindow(seen.current, twd, Date.now(), layS.historyMinutes)');
    // Samples older than the window drop out
    const t0 = 1_000_000;
    const w = windWindow([{ t: t0, twd: 350 }, { t: t0 + 9 * 60000, twd: 10 }], 5, t0 + 11 * 60000, 10);
    expect(w.map((x) => x.twd)).toEqual([10, 5]);
    expect(read('src/screens/SettingsScreen.tsx')).toContain('<LaylineSettingsGroup />');
  });

  it('AT-V314-28 tide correction: the laylines are tracks over the ground (forecast tide or live COG/SOG); off: headings', () => {
    // 1 kn tide setting east on a starboard tack heading 315 at 6 kn
    const tide = { set: 90, drift: 1 };
    const on = windRoseModel({ ...base, current: tide });
    const off = windRoseModel({ ...base, current: tide, tideCorrection: false });
    expect(off.laylines.starboard).toBe(315);
    expect(on.laylines.starboard).toBeGreaterThan(315); // pushed east, towards north
    expect(on.layCurrent).toEqual(tide);
    expect(off.layCurrent).toBeUndefined();
    // Live: heading 000 at 6 kn through the water, 1 kn east over the ground → the tide sets east
    expect(currentFromMotion(0, 6, 9.5, 6.08)).toEqual({ set: 90, drift: 1 });
    expect(currentFromMotion(0, 6, 0, 6)).toBeNull(); // no tide
    expect(currentFromMotion(undefined, 6, 0, 6)).toBeNull();
    const live = windRoseModel({ ...base, heading: 0, cog: 9.5, sog: 6.08, bearingToWaypoint: undefined });
    expect(live.layCurrent).toEqual({ set: 90, drift: 1 });
  });
});
