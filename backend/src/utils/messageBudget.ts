/**
 * Per-user SMS/WhatsApp message budget (sliding window), shared by every route
 * that sends SMS or WhatsApp messages (each message counts once).
 *
 * Every SMS and WhatsApp template message is charged, so this caps how many one
 * account can trigger, whatever the client sends. In memory: counts reset when the
 * app restarts and are per instance (see "Open risks" in DEPLOYMENT.md).
 */
export const MESSAGE_LIMIT_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;

const sentAt = new Map<string, number[]>();

/**
 * Records one message for `userId` and returns true if it is within the budget;
 * returns false (and records nothing) if the budget is used up.
 */
export function tryConsumeMessage(userId: string, now: number = Date.now()): boolean {
  const recent = (sentAt.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MESSAGE_LIMIT_PER_HOUR) {
    sentAt.set(userId, recent);
    return false;
  }
  recent.push(now);
  sentAt.set(userId, recent);
  return true;
}

/** For tests */
export function resetMessageBudget(): void {
  sentAt.clear();
}
