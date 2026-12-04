/**
 * Per-user message budgets (sliding window) for paid channels, shared by every
 * route that sends on that channel.
 *
 * Twilio charges per SMS and Meta charges per WhatsApp conversation, so these cap
 * how many messages one account can trigger, whatever the client sends. Each
 * channel has its own budget. In memory: counts reset when the app restarts and
 * are per instance (see "Open risks" in DEPLOYMENT.md).
 */
export const SMS_LIMIT_PER_HOUR = 5;
export const WHATSAPP_LIMIT_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;

function createBudget(limit: number) {
  const sentAt = new Map<string, number[]>();
  return {
    /**
     * Records one message for `userId` and returns true if it is within the budget;
     * returns false (and records nothing) if the budget is used up.
     */
    tryConsume(userId: string, now: number = Date.now()): boolean {
      const recent = (sentAt.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
      if (recent.length >= limit) {
        sentAt.set(userId, recent);
        return false;
      }
      recent.push(now);
      sentAt.set(userId, recent);
      return true;
    },
    reset(): void {
      sentAt.clear();
    },
  };
}

const smsBudget = createBudget(SMS_LIMIT_PER_HOUR);
const whatsAppBudget = createBudget(WHATSAPP_LIMIT_PER_HOUR);

export const tryConsumeSms = smsBudget.tryConsume;
export const tryConsumeWhatsApp = whatsAppBudget.tryConsume;

/** For tests */
export function resetSmsBudget(): void {
  smsBudget.reset();
}

/** For tests */
export function resetWhatsAppBudget(): void {
  whatsAppBudget.reset();
}
