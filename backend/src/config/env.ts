// Startup configuration checks.
//
// Settings the server cannot work without are checked once at startup, so a
// missing value stops the server with a clear message instead of failing later
// inside a request (for example, a registration that saves the user and then
// cannot issue a login token).

/** Settings that must be set before the server starts. */
export const REQUIRED_ENV_VARS = ['JWT_SECRET'] as const;

/** The placeholder from .env.example, which must not be used outside development. */
export const EXAMPLE_JWT_SECRET = 'your-super-secret-jwt-key-change-this-in-production';

/**
 * Returns one message per configuration problem; an empty list means the
 * configuration is usable.
 */
export function findConfigProblems(
  env: Record<string, string | undefined> = process.env
): string[] {
  const problems: string[] = [];

  for (const name of REQUIRED_ENV_VARS) {
    if (!env[name] || !env[name]!.trim()) {
      problems.push(`${name} is not set. Add it to backend/.env (see backend/.env.example).`);
    }
  }

  if (env.NODE_ENV === 'production' && env.JWT_SECRET === EXAMPLE_JWT_SECRET) {
    problems.push(
      'JWT_SECRET is still the example value from .env.example. Set a long random secret in production.'
    );
  }

  return problems;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  phoneNumber: string;
}

/**
 * Twilio (SMS) is optional. Returns its settings only when they look usable;
 * otherwise `config` is null and SMS stays off. `warning` explains why when the
 * settings are present but unusable, for example the placeholders copied from
 * .env.example, so the server starts instead of crashing in the Twilio SDK.
 */
export function getTwilioConfig(
  env: Record<string, string | undefined> = process.env
): { config: TwilioConfig | null; warning: string | null } {
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim() ?? '';
  const authToken = env.TWILIO_AUTH_TOKEN?.trim() ?? '';
  const phoneNumber = env.TWILIO_PHONE_NUMBER?.trim() ?? '';

  if (!accountSid && !authToken && !phoneNumber) {
    return { config: null, warning: null };
  }

  const problems: string[] = [];
  if (!accountSid.startsWith('AC')) {
    problems.push('TWILIO_ACCOUNT_SID must be a Twilio Account SID starting with "AC"');
  }
  if (!authToken || authToken.startsWith('your-')) {
    problems.push('TWILIO_AUTH_TOKEN is not set');
  }
  if (!/^\+[1-9]\d{6,14}$/.test(phoneNumber)) {
    problems.push('TWILIO_PHONE_NUMBER must be in E.164 format, e.g. +15551234567');
  }

  if (problems.length > 0) {
    return {
      config: null,
      warning:
        `SMS disabled: ${problems.join('; ')}. ` +
        'Set real Twilio values in backend/.env, or remove the TWILIO_* lines to turn SMS off.',
    };
  }
  return { config: { accountSid, authToken, phoneNumber }, warning: null };
}
