import { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from './codes';

// The other two classes, for the server entry only. With EMAIL_SEND_ERROR_CODES
// they cover every code the email routes answer, each code once
// (error-classes.test.ts). INVALID_REQUEST is the one code in two lists: a
// TypeError, or an EmailSendError when AuthOwl flags its problem unconfirmed
// (isEmailSendError).

/**
 * The codes thrown as `EmailUnavailableError`: retry after
 * `retryAfterSeconds`, a send with the same idempotency key and the same
 * input. `EMAIL_SEND_IN_PROGRESS` is here because an earlier request with the
 * key is still being sent.
 */
export const EMAIL_UNAVAILABLE_CODES = Object.freeze([
  'EMAIL_SEND_IN_PROGRESS',
  'EMAIL_UNAVAILABLE',
  'EMAIL_RATE_LIMITED',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const);

/**
 * The codes thrown as a `TypeError`: the secret key, its scopes or the request
 * must change before the same call can succeed. An `INVALID_REQUEST` that
 * AuthOwl flags `unconfirmed` is an `EmailSendError` instead, so the flag
 * reaches the caller.
 */
export const EMAIL_CONFIGURATION_CODES = Object.freeze([
  'INVALID_REQUEST',
  'INSUFFICIENT_SCOPE',
  'INVALID_SECRET_KEY',
  'SECRET_KEY_REQUIRED',
] as const);

/**
 * The longest code of the three classes: an error message shows at most this
 * many characters of a code this version does not know.
 */
export const CODE_LIMIT = Math.max(
  ...[...EMAIL_SEND_ERROR_CODES, ...EMAIL_UNAVAILABLE_CODES, ...EMAIL_CONFIGURATION_CODES]
    .map((code) => code.length),
);

const includes = (codes: readonly string[], code: string) => codes.includes(code);

/**
 * Whether a problem is thrown as an `EmailSendError`: its code is one of
 * EMAIL_SEND_ERROR_CODES and no `TypeError` code, or AuthOwl flags it
 * `unconfirmed`.
 */
export function isEmailSendError(code: string, unconfirmed: boolean): code is EmailSendErrorCode {
  return includes(EMAIL_SEND_ERROR_CODES, code) && (unconfirmed || !isConfigurationCode(code));
}

export function isUnavailableCode(code: string): boolean {
  return includes(EMAIL_UNAVAILABLE_CODES, code);
}

export function isConfigurationCode(code: string): boolean {
  return includes(EMAIL_CONFIGURATION_CODES, code);
}
