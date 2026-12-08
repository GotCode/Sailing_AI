/**
 * Remembers on the device that the safety disclaimer was accepted (works with no network).
 * A new DISCLAIMER_VERSION asks for acceptance again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DISCLAIMER_VERSION } from '../data/disclaimer';

export const DISCLAIMER_STORAGE = 'disclaimer_accepted';

export interface DisclaimerAcceptance {
  version: number;
  acceptedAt: string;
}

export async function getDisclaimerAcceptance(): Promise<DisclaimerAcceptance | null> {
  try {
    const raw = await AsyncStorage.getItem(DISCLAIMER_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.version === 'number' && typeof parsed?.acceptedAt === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/** True when the current version of the disclaimer was accepted on this device */
export async function isDisclaimerAccepted(): Promise<boolean> {
  const a = await getDisclaimerAcceptance();
  return !!a && a.version >= DISCLAIMER_VERSION;
}

export async function acceptDisclaimer(now: Date = new Date()): Promise<DisclaimerAcceptance> {
  const value: DisclaimerAcceptance = { version: DISCLAIMER_VERSION, acceptedAt: now.toISOString() };
  await AsyncStorage.setItem(DISCLAIMER_STORAGE, JSON.stringify(value));
  return value;
}
