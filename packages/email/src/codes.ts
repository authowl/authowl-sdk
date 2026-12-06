// The codes an EmailSendError carries, safe to import anywhere. Classification
// is by code, never by status alone: the daily cap is a 429 and the monthly cap
// a 403, and neither is a short rate limit or a key problem. The other classes
// are in error-classes.ts, for the server entry only.

/**
 * The codes an `EmailSendError` carries: AuthOwl refused this request and
 * said why. `INVALID_REQUEST` is one only when AuthOwl flags the problem
 * `unconfirmed`; otherwise it is a `TypeError`. Before you send under a new
 * idempotency key, follow the retry rule on `EmailSendError`.
 */
export const EMAIL_SEND_ERROR_CODES = Object.freeze([
  'IDEMPOTENCY_KEY_REUSED',
  'EMAIL_SEND_UNCONFIRMED',
  'PAYLOAD_TOO_LARGE',
  'EMAIL_NOT_CONNECTED',
  'EMAIL_SENDING_PAUSED',
  'EMAIL_LIVE_SENDING_NOT_ENABLED',
  'EMAIL_FROM_DOMAIN_NOT_VERIFIED',
  'EMAIL_RECIPIENT_SUPPRESSED',
  'EMAIL_TEMPLATE_NOT_FOUND',
  'EMAIL_REJECTED',
  'EMAIL_TRANSPORT_NOT_READY',
  'EMAIL_SENDING_DAILY_CAP_REACHED',
  'EMAIL_SENDING_MONTHLY_CAP_REACHED',
  'EMAIL_SCHEDULE_LIMIT_REACHED',
  'EMAIL_SCHEDULE_NOT_CANCELLABLE',
  'NOT_FOUND',
  'INVALID_REQUEST',
] as const);

export type EmailSendErrorCode = typeof EMAIL_SEND_ERROR_CODES[number];
