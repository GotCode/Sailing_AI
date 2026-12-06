// Startup configuration checks.
//
// Settings the server cannot work without are checked once at startup, so a
// missing value stops the server with a clear message instead of failing later
// inside a request (for example, a registration that saves the user and then
// cannot issue a login token).

import { appWebUrlProblem } from '../services/passwordReset';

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

  const webUrlProblem = appWebUrlProblem(env.APP_WEB_URL);
  if (webUrlProblem) problems.push(webUrlProblem);

  return problems;
}
