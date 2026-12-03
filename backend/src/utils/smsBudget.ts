/**
 * Per-user SMS budget (sliding window), shared by every route that sends SMS.
 *
 * Twilio charges per message, so this caps how many SMS one account can trigger,
 * whatever the client sends. In memory: counts reset when the app restarts and are
 * per instance (see "Open risks" in DEPLOYMENT.md).
 */
export const SMS_LIMIT_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;

const sentAt = new Map<string, number[]>();

/**
 * Records one SMS for `userId` and returns true if it is within the budget;
 * returns false (and records nothing) if the budget is used up.
 */
export function tryConsumeSms(userId: string, now: number = Date.now()): boolean {
  const recent = (sentAt.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= SMS_LIMIT_PER_HOUR) {
    sentAt.set(userId, recent);
    return false;
  }
  recent.push(now);
  sentAt.set(userId, recent);
  return true;
}

/** For tests */
export function resetSmsBudget(): void {
  sentAt.clear();
}
