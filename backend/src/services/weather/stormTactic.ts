// Lagoon 440 heavy-weather tactic selection.
// Ported unchanged from the app (src/utils/sailingCalculations.ts, evaluateStormTactic)
// so the agent gives the same advice the app shows.

import { StormHandlingEquipment, StormHandlingRecommendation, StormTactic } from './types';

export function evaluateStormTactic(
  windSpeed: number,      // TWS in knots
  waveHeight: number,     // metres
  wavePeriod: number,     // seconds between crests (0 = unknown)
  seaRoomNm: number,      // available run downwind before land
  equipment: StormHandlingEquipment
): StormHandlingRecommendation {
  // ── Normal conditions ─────────────────────────────────────────
  if (windSpeed < 25) {
    return {
      tactic: 'normal',
      label: 'NORMAL SAILING',
      reason: 'Conditions within normal sailing parameters.',
      details: [],
      severity: 'normal',
    };
  }

  const details: string[] = [];
  let tactic: StormTactic;
  let label: string;
  let reason: string;
  let severity: 'caution' | 'danger';

  // Flags
  const shortPeriodWaves = wavePeriod > 0 && wavePeriod < 8;       // short, steep waves
  const longPeriodSwells  = wavePeriod >= 8;                        // massive rolling swells
  const bridgeDeckRisk    = waveHeight > 3.0 || (waveHeight > 2.5 && shortPeriodWaves);
  const limitedSeaRoom    = seaRoomNm < 20;

  details.push(`Wind: ${windSpeed.toFixed(0)} kts`);
  details.push(`Waves: ${waveHeight.toFixed(1)} m${wavePeriod > 0 ? ` / ${wavePeriod.toFixed(0)}s period` : ''}`);
  details.push(`Sea room: ${seaRoomNm.toFixed(0)} nm downwind`);
  if (equipment.hasParachuteSeaAnchor) details.push('Equipment: Parachute sea anchor available');
  if (equipment.hasJordanSeriesDrogue) details.push('Equipment: Jordan Series Drogue available');

  // ── Survival conditions (> 45 kts) ───────────────────────────
  if (windSpeed > 45) {
    severity = 'danger';

    if (limitedSeaRoom || !equipment.hasJordanSeriesDrogue) {
      // No room or no drogue → heave-to with engine assist
      tactic = 'heave-to';
      label = 'HEAVE-TO (SURVIVAL)';
      reason = limitedSeaRoom
        ? 'Sea room too limited to run off safely. Heave-to with engine assist to hold 45° to seas.'
        : 'No Jordan Series Drogue aboard — running off risks uncontrolled surfing. Heave-to with engine assist.';
      details.push('Use engines at low RPM to help maintain angle to seas');
      details.push('Remove all bimini/flybridge enclosures to reduce windage');
      if (equipment.hasParachuteSeaAnchor) {
        details.push('Deploy parachute sea anchor from bow for maximum stability');
      }
    } else {
      // Drogue + sea room → run off
      tactic = 'run-off';
      label = 'RUN OFF (WITH DROGUE)';
      reason = 'Survival conditions. Run off downwind with Jordan Series Drogue for speed control.';
      details.push('Deploy Jordan Series Drogue from stern');
      details.push('Target 4–5 kts boat speed for steering control');
      details.push('Monitor for bow burying — if surfing accelerates, increase drogue drag');
      if (!equipment.autopilotReliable) {
        details.push('⚠️ Autopilot unreliable — requires active hand-steering');
      }
    }
  }
  // ── Heavy storm (35–45 kts) ───────────────────────────────────
  else if (windSpeed > 35) {
    severity = 'danger';

    if (bridgeDeckRisk && equipment.hasJordanSeriesDrogue && !limitedSeaRoom) {
      // Bridge deck slamming → switch to run off
      tactic = 'run-off';
      label = 'RUN OFF (BRIDGE DECK RISK)';
      reason = 'Bridge deck slamming risk in beam-on heave-to position. Run off to reduce impact.';
      details.push('Wave height risks violent bridge deck hits when hove-to');
      details.push('Deploy Jordan Series Drogue from stern');
      details.push('Remove flybridge enclosures to reduce windage drag');
    } else {
      // Default: heave-to
      tactic = 'heave-to';
      label = 'HEAVE-TO';
      reason = 'Heavy storm conditions. Heave-to to create protective wave slick to windward.';
      details.push('Back storm jib, deep reef main, wheel slightly to windward');
      details.push('Target 40°–60° angle to wind');
      if (bridgeDeckRisk) {
        details.push('⚠️ Monitor bridge deck slamming — if violent, turn downwind immediately');
      }
      details.push('Use engines at low RPM if needed to maintain angle');
    }
  }
  // ── Moderate heavy weather (25–35 kts) ────────────────────────
  else {
    severity = 'caution';
    tactic = 'heave-to';
    label = 'HEAVE-TO (CAUTION)';
    reason = 'Moderate heavy weather. Heave-to if crew needs rest, repairs, or conditions are uncomfortable.';
    details.push('Deeply reef main + backed jib to create slick');
    details.push('Use for crew rest, cooking, or rigging repairs');
    if (waveHeight > 2.0) {
      details.push(`Wave height ${waveHeight.toFixed(1)}m — monitor for bridge deck impact`);
    }

    // Could also motor through at this level
    if (equipment.autopilotReliable) {
      tactic = 'motor';
      label = 'MOTOR THROUGH (or HEAVE-TO)';
      reason = 'Moderate conditions — can motor through with reefed sails or heave-to for crew comfort.';
      details.push('Autopilot reliable — motoring through is viable');
    }
  }

  return { tactic, label, reason, details, severity };
}
