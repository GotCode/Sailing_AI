/**
 * Pre-departure safety checklist (G-26). Kept with the route, so it is on every device the
 * route syncs to. Critical items left open are shown as a warning before a route is used;
 * the skipper decides, the app does not block departure.
 */
import { ChecklistItem, Route } from '../types/sailing';

type ItemTemplate = Omit<ChecklistItem, 'done'>;

export const DEFAULT_CHECKLIST: ItemTemplate[] = [
  { id: 'epirb', label: 'EPIRB / PLB registered, in date and armed', category: 'safety', critical: true },
  { id: 'liferaft', label: 'Life raft in service date and accessible', category: 'safety', critical: true },
  { id: 'lifejackets', label: 'Lifejackets, harnesses and jacklines rigged', category: 'safety', critical: true },
  { id: 'mob', label: 'MOB gear (danbuoy, throw line, recovery) ready', category: 'safety', critical: true },
  { id: 'flares', label: 'Flares in date; fire extinguishers and first-aid kit checked', category: 'safety', critical: false },
  { id: 'comms', label: 'VHF / DSC radio checked; satellite comms or SSB tested', category: 'communications', critical: true },
  { id: 'float-plan', label: 'Float plan (route, ETA, crew) left with a shore contact', category: 'communications', critical: true },
  { id: 'weather', label: 'Latest forecast checked (GRIB downloaded for offline use)', category: 'weather', critical: true },
  { id: 'plan-b', label: 'Plan B ports chosen and charts for them on board', category: 'navigation', critical: true },
  { id: 'charts', label: 'Charts / chart plotter updated; route checked for hazards', category: 'navigation', critical: true },
  { id: 'nav-lights', label: 'Navigation lights and AIS working', category: 'navigation', critical: false },
  { id: 'engine', label: 'Engines: oil, coolant, belts, impellers; fuel and water tanks full', category: 'boat', critical: false },
  { id: 'rig', label: 'Rig, sails and reefing lines inspected', category: 'boat', critical: false },
  { id: 'bilge', label: 'Bilge pumps working; seacocks and hatches closed', category: 'boat', critical: false },
  { id: 'crew-brief', label: 'Crew briefed: safety gear, MOB drill, watch schedule', category: 'crew', critical: true },
  { id: 'provisions', label: 'Food, water and seasickness remedies on board', category: 'crew', critical: false },
];

export function createChecklist(): ChecklistItem[] {
  return DEFAULT_CHECKLIST.map((item) => ({ ...item, done: false }));
}

/** The route's checklist, filling in any item added since the route was saved. */
export function checklistFor(route: Pick<Route, 'checklist'> | null | undefined): ChecklistItem[] {
  const saved = new Map((route?.checklist ?? []).map((i) => [i.id, i]));
  const items = DEFAULT_CHECKLIST.map((t) => ({ ...t, done: saved.get(t.id)?.done ?? false }));
  // Keep items the user's copy has that we no longer ship (never silently drop a tick)
  for (const [id, item] of saved) if (!items.some((i) => i.id === id)) items.push({ ...item });
  return items;
}

export function toggleChecklistItem(items: ChecklistItem[], id: string): ChecklistItem[] {
  return items.map((i) => (i.id === id ? { ...i, done: !i.done } : i));
}

export interface ChecklistStatus {
  done: number;
  total: number;
  missingCritical: ChecklistItem[];
  ready: boolean; // every critical item done
}

export function checklistStatus(items: ChecklistItem[]): ChecklistStatus {
  const missingCritical = items.filter((i) => i.critical && !i.done);
  return {
    done: items.filter((i) => i.done).length,
    total: items.length,
    missingCritical,
    ready: missingCritical.length === 0,
  };
}

/** Warning text for open critical items, or null when ready. */
export function checklistWarning(items: ChecklistItem[]): string | null {
  const { missingCritical } = checklistStatus(items);
  if (missingCritical.length === 0) return null;
  return `${missingCritical.length} critical pre-departure item${missingCritical.length === 1 ? '' : 's'} not done:\n• ${missingCritical
    .map((i) => i.label)
    .join('\n• ')}`;
}
