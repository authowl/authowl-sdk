import { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from './codes';

// The other two classes, for the server entry only. With EMAIL_SEND_ERROR_CODES
// they cover every code the email routes answer, each code once
// (error-classes.test.ts).

/**
 * The codes thrown as `EmailUnavailableError`: retry after
 * `retryAfterSeconds`, a send with the same idempotency key.
 */
export const EMAIL_UNAVAILABLE_CODES = Object.freeze([
  'EMAIL_UNAVAILABLE',
  'EMAIL_RATE_LIMITED',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const);

/**
 * The codes thrown as a `TypeError`: the secret key, its scopes or the request
 * must change before the same call can succeed.
 */
export const EMAIL_CONFIGURATION_CODES = Object.freeze([
  'INVALID_REQUEST',
  'INSUFFICIENT_SCOPE',
  'INVALID_SECRET_KEY',
  'SECRET_KEY_REQUIRED',
] as const);

const includes = (codes: readonly string[], code: string) => codes.includes(code);

export function isEmailSendErrorCode(code: string): code is EmailSendErrorCode {
  return includes(EMAIL_SEND_ERROR_CODES, code);
}

export function isUnavailableCode(code: string): boolean {
  return includes(EMAIL_UNAVAILABLE_CODES, code);
}

export function isConfigurationCode(code: string): boolean {
  return includes(EMAIL_CONFIGURATION_CODES, code);
}
