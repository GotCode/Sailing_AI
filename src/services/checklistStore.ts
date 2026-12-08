/**
 * The pre-departure checklist of the passage being planned, shared by the Sailing tab (which
 * plans the route and keeps the checklist with it) and the Passage tab (where it is ticked off,
 * v3.0 #2A). Kept on the device so it survives a restart with no network.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChecklistItem } from '../types/sailing';
import { createChecklist, toggleChecklistItem } from '../utils/preDepartureChecklist';

const STORAGE_KEY = 'passage_checklist';

type Listener = (items: ChecklistItem[]) => void;

let items: ChecklistItem[] = createChecklist();
let loaded = false;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(items);
}

async function save() {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Kept in memory; saved again on the next change
  }
}

export async function loadChecklist(): Promise<ChecklistItem[]> {
  if (loaded) return items;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) items = parsed;
    }
  } catch {
    // Use the default checklist
  }
  loaded = true;
  emit();
  return items;
}

export function getChecklist(): ChecklistItem[] {
  return items;
}

export function setChecklist(next: ChecklistItem[]): void {
  items = next;
  loaded = true;
  emit();
  save();
}

export function toggleChecklist(id: string): ChecklistItem[] {
  setChecklist(toggleChecklistItem(items, id));
  return items;
}

export function subscribeChecklist(listener: Listener): () => void {
  listeners.add(listener);
  listener(items);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests */
export function resetChecklistStore(): void {
  items = createChecklist();
  loaded = false;
  listeners.clear();
}
