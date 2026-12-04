// Password rules for NEW passwords - must match backend/src/routes/auth.ts.
export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt ignores everything after 72 bytes, so longer passwords are refused rather than truncated. */
export const MAX_PASSWORD_BYTES = 72;

function utf8Length(value: string): number {
  let bytes = 0;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Returns an error message, or null when the password is acceptable. */
export function validateNewPassword(password: string): string | null {
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`;
  }
  if (utf8Length(password) > MAX_PASSWORD_BYTES) {
    return 'Password is too long (maximum 72 bytes)';
  }
  return null;
}
