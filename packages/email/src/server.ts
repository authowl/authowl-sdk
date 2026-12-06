import {
  AuthOwlAdminApiError,
  AuthOwlAdminNetworkError,
  createAdminClient,
  type AdminClient,
  type AdminOperationInput,
} from '@authowl/core/server';
import type { EmailSendErrorCode } from './codes';
import {
  CODE_LIMIT,
  isConfigurationCode,
  isEmailSendError,
} from './error-classes';
import {
  decodeCancelledEmail,
  decodeEmail,
  decodeSentEmail,
  type CancelledEmail,
  type Email,
  type EmailClientOptions,
  type SendEmailInput,
  type SentEmail,
} from './wire';

const SECRET_KEY_ENV = 'AUTHOWL_EMAIL_SECRET_KEY';
const API_URL_ENV = 'AUTHOWL_API_URL';
const SEND_UNAVAILABLE_MESSAGE = 'Email is unavailable, and the email may already be sent. '
  + "Retry with the same idempotency key and the same input, within 24 hours of the key's first attempt.";
const IN_PROGRESS_MESSAGE = 'An earlier request with this idempotency key is still being sent. '
  + 'Retry with the same idempotency key and the same input after retryAfterSeconds.';
const UNCONFIRMED_NEXT_STEP = 'Look for the email in Email Activity before you send it under a new idempotency key.';
const SEND_KEY = 'Sending and cancelling email need a secret key whose scopes are only emails:send, or emails:send and emails:read.';
// The most of AuthOwl's explanation an error shows, in characters.
const DETAIL_LIMIT = 500;
// The most unknown input keys a TypeError names, and of each name it shows.
const NAMES_SHOWN = 10;
const NAME_LIMIT = 64;
// Dropped from text an error shows: format characters (bidi controls and
// zero-width characters) and lone surrogates. Control characters and line
// separators become spaces.
const HIDDEN = /[\p{Cf}\p{Cs}]/gu;
const BREAKS = /[\p{Cc}\u2028\u2029]/gu;
// The body's fields, by their names on the wire.
const SEND_FIELDS = [
  'from',
  'to',
  'cc',
  'bcc',
  'replyTo',
  'subject',
  'html',
  'text',
  'templateId',
  'variables',
  'scheduledAt',
] as const;
// Every key sendEmail takes; any other key throws.
const INPUT_KEYS: ReadonlySet<string> = new Set([...SEND_FIELDS, 'idempotencyKey']);

/** What a rejected call was doing, for the error a developer reads. */
type EmailCall = Readonly<{
  name: string;
  what: string;
  /** Which key the call needs. */
  key: string;
  unavailable: string;
}>;

const SEND: EmailCall = {
  name: 'sendEmail',
  what: 'email',
  key: SEND_KEY,
  unavailable: SEND_UNAVAILABLE_MESSAGE,
};
const LOOKUP: EmailCall = {
  name: 'getEmail',
  what: 'email lookup',
  key: 'Reading an email needs a secret key with the emails:read scope.',
  unavailable: 'Email is unavailable. Retry the lookup.',
};
const CANCEL: EmailCall = {
  name: 'cancelScheduledEmail',
  what: 'cancel',
  key: SEND_KEY,
  unavailable: 'Email is unavailable. Retry the cancel.',
};

type SendEmailBody = AdminOperationInput<'sendEmail'>['body'];

/**
 * AuthOwl refused the request, and `code` says why; the message carries
 * AuthOwl's own explanation. `cause` is the raw `AuthOwlAdminApiError`, on
 * purpose: it keeps the server's whole detail, uncapped, and holds no secret
 * key and nothing from the request you sent.
 *
 * The retry rule: after any `EmailUnavailableError`, or any error with
 * `unconfirmed: true`, for a key, no later refusal proves nothing was sent.
 * `EmailUnavailableError` has no `unconfirmed` field, because the class itself
 * means the email may be sent. A false `unconfirmed` is not proof that nothing
 * was sent either: the flag speaks only for the key's current 24 hours. Keep
 * the same key and the same input. Use a new key only when that key cannot
 * finish the send: after `EMAIL_SEND_UNCONFIRMED`, or after a refusal that
 * makes you change the email, since the same key answers a changed email with
 * `IDEMPOTENCY_KEY_REUSED`. If the key has had an `EmailUnavailableError` or
 * any error with `unconfirmed: true`, first confirm in Email Activity that the
 * email was not sent, and only then use a new key.
 */
export class EmailSendError extends Error {
  readonly code: EmailSendErrorCode;
  readonly status: number;
  /**
   * True when AuthOwl cannot vouch that nothing was sent under this key in its
   * current 24 hours, so the email may already be sent. Always true for
   * `EMAIL_SEND_UNCONFIRMED`. False is not proof that nothing was sent.
   */
  readonly unconfirmed: boolean;
  /**
   * AuthOwl's explanation, also in the message: at most 500 characters, with
   * control characters replaced by spaces. Null when AuthOwl gave none.
   */
  readonly detail: string | null;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;

  constructor(input: Readonly<{
    code: EmailSendErrorCode;
    status: number;
    /** AuthOwl's explanation, added to the message. */
    detail?: string | null;
    /** AuthOwl said it cannot vouch that nothing was sent. */
    unconfirmed?: boolean;
    retryAfterSeconds?: number | null;
    requestId?: string | null;
    cause?: unknown;
  }>) {
    const detail = (input.detail && shown(input.detail, DETAIL_LIMIT)) || null;
    const message = withDetail(`AuthOwl refused the email request with ${input.code}.`, detail);
    super(input.code === 'EMAIL_SEND_UNCONFIRMED' ? `${message} ${UNCONFIRMED_NEXT_STEP}` : message, {
      cause: input.cause,
    });
    this.name = 'EmailSendError';
    this.code = input.code;
    this.status = input.status;
    this.unconfirmed = input.unconfirmed === true || input.code === 'EMAIL_SEND_UNCONFIRMED';
    this.detail = detail;
    this.retryAfterSeconds = input.retryAfterSeconds ?? null;
    this.requestId = input.requestId ?? null;
  }
}

/**
 * Email did not answer, answered with a rate limit or a server error, or is
 * still sending an earlier request with the same idempotency key
 * (`EMAIL_SEND_IN_PROGRESS`), so a send may already have gone out. Retry it
 * with the same idempotency key and the same input, within 24 hours of the
 * key's first attempt: for those 24 hours the key returns the same email, and
 * after them it can start a new send. `retryAfterSeconds` is the server's
 * retry delay when it sent one, otherwise null.
 */
export class EmailUnavailableError extends Error {
  readonly retryAfterSeconds: number | null;

  constructor(
    cause: unknown,
    options: Readonly<{
      /** The server's retry delay in whole seconds, when it sent one. */
      retryAfterSeconds?: number | null;
      /** Replaces the default message, which is about a send. */
      message?: string;
    }> = {},
  ) {
    super(options.message ?? SEND_UNAVAILABLE_MESSAGE, { cause });
    this.name = 'EmailUnavailableError';
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

function withDetail(message: string, detail: string | null): string {
  return detail ? `${message} ${detail}` : message;
}

/**
 * Text as an error shows it: HIDDEN characters dropped, BREAKS made spaces, and
 * text over `limit` characters cut to fit, ending in `...`. Only the head can
 * show, so a long text is never expanded whole.
 */
function shown(text: string, limit: number): string {
  const head = text.slice(0, limit * 4);
  const characters = Array.from(head.replace(HIDDEN, '').replace(BREAKS, ' ').trim());
  return characters.length > limit || head.length < text.length
    ? `${characters.slice(0, limit - 3).join('')}...`
    : characters.join('');
}

/** What a rejected call's problem says, as its error shows it. */
type Refusal = Readonly<{ code: string; detail: string | null }>;

/**
 * The error a rejected call throws. Any 401 is a key problem. Otherwise a code
 * AuthOwl documents decides alone. A network failure, a timeout and any 5xx
 * are an outage; so is a code this version does not know, because an outage
 * keeps a send on the same idempotency key and the same input.
 */
function emailFailure(error: unknown, call: EmailCall): unknown {
  if (error instanceof AuthOwlAdminNetworkError) {
    return new EmailUnavailableError(error, { message: call.unavailable });
  }
  if (!(error instanceof AuthOwlAdminApiError)) return error;

  const { code, status } = error;
  const refusal: Refusal = {
    code: shown(code, CODE_LIMIT),
    detail: shown(error.problem.detail, DETAIL_LIMIT) || null,
  };
  if (status === 401) return configurationError(error, call, refusal);
  const unconfirmed = error.problem.unconfirmed === true;
  if (status < 500 && isEmailSendError(code, unconfirmed)) {
    return new EmailSendError({
      code,
      status,
      detail: error.problem.detail,
      unconfirmed,
      retryAfterSeconds: error.retryAfterSeconds,
      requestId: error.requestId ?? null,
      cause: error,
    });
  }
  if (status < 500 && isConfigurationCode(code)) return configurationError(error, call, refusal);
  const lead = code === 'EMAIL_SEND_IN_PROGRESS' ? IN_PROGRESS_MESSAGE : call.unavailable;
  return new EmailUnavailableError(error, {
    retryAfterSeconds: error.retryAfterSeconds,
    message: `${lead} AuthOwl answered ${refusal.code}${refusal.detail ? `: ${refusal.detail}` : '.'}`,
  });
}

function configurationError(error: AuthOwlAdminApiError, call: EmailCall, refusal: Refusal): TypeError {
  const { code, detail } = refusal;
  if (error.code === 'INSUFFICIENT_SCOPE') {
    return new TypeError(
      withDetail(`This AuthOwl secret key cannot make the ${call.what} request.`, detail)
        + ` ${call.key} A key's scopes are fixed when it is created: create a new secret key.`,
      { cause: error },
    );
  }
  if (error.status === 401) {
    return new TypeError(
      withDetail(`AuthOwl rejected the secret key with ${code}.`, detail) + ` ${call.key}`,
      { cause: error },
    );
  }
  return new TypeError(
    withDetail(`AuthOwl rejected the ${call.what} request with ${code}.`, detail),
    { cause: error },
  );
}

function environment(name: string): string | undefined {
  return typeof process === 'undefined' ? undefined : process.env[name];
}

function adminClient(options: EmailClientOptions, call: EmailCall): AdminClient {
  const secretKey = options.secretKey ?? environment(SECRET_KEY_ENV);
  if (!secretKey) {
    throw new TypeError(
      `${call.name} needs an AuthOwl secret key. ${call.key} Set ${SECRET_KEY_ENV} or pass secretKey; AUTHOWL_SECRET_KEY is never read.`,
    );
  }
  const apiUrl = options.apiUrl ?? environment(API_URL_ENV);
  if (!apiUrl) {
    throw new TypeError(`${call.name} needs your AuthOwl API URL. Set ${API_URL_ENV} or pass apiUrl.`);
  }
  return createAdminClient({ secretKey, apiUrl, fetch: options.fetch });
}

/**
 * Make one Admin API call and decode its answer. `fail` receives a rejected
 * call and either returns the value to resolve with or throws. An answer the
 * decoder refuses is an outage. Nothing is retried.
 */
async function callEmail<Result, Value>(
  call: EmailCall,
  options: EmailClientOptions,
  send: (admin: AdminClient) => Promise<Result>,
  decode: (result: Result) => Value,
  fail: (error: unknown) => Value = (error) => {
    throw emailFailure(error, call);
  },
): Promise<Value> {
  const admin = adminClient(options, call);
  let result: Result;
  try {
    result = await send(admin);
  } catch (error) {
    return fail(error);
  }
  try {
    return decode(result);
  } catch (error) {
    throw new EmailUnavailableError(error, { message: call.unavailable });
  }
}

function scheduledAt(value: unknown): unknown {
  if (!(value instanceof Date)) return value;
  if (Number.isNaN(value.getTime())) {
    throw new TypeError('scheduledAt must be a valid Date or an RFC 3339 string.');
  }
  return value.toISOString();
}

/**
 * The request body: each field the input holds. A key sendEmail does not take
 * throws, naming it, so a misspelled `scheduled_at` never sends at once an
 * email meant for later. A field the send's kind does not take is still sent,
 * so AuthOwl refuses the request instead of an email going out without it.
 */
function sendBody(input: SendEmailInput): SendEmailBody {
  const unknown = Object.keys(input).filter((key) => !INPUT_KEYS.has(key));
  if (unknown.length > 0) {
    const names = unknown.slice(0, NAMES_SHOWN).map((key) => shown(key, NAME_LIMIT)).join(', ');
    const more = unknown.length > NAMES_SHOWN ? ` and ${unknown.length - NAMES_SHOWN} more` : '';
    throw new TypeError(
      `sendEmail does not take ${names}${more}, so this call sent nothing. It takes ${[...INPUT_KEYS].join(', ')}.`,
    );
  }
  const fields: Readonly<Partial<Record<typeof SEND_FIELDS[number], unknown>>> = input;
  const body: Record<string, unknown> = {};
  for (const field of SEND_FIELDS) {
    const value = field === 'scheduledAt' ? scheduledAt(fields.scheduledAt) : fields[field];
    if (value !== undefined) body[field] = value;
  }
  // The values are the caller's own, typed by SendEmailInput; AuthOwl checks every rule.
  return body as SendEmailBody;
}

function validateEmailId(emailId: unknown): asserts emailId is string {
  if (typeof emailId !== 'string' || emailId.length === 0) {
    throw new TypeError('emailId must be a non-empty string.');
  }
}

/**
 * Send one email now, or schedule it with `scheduledAt`, from any Node server
 * or worker. Needs a secret key whose scopes are only `emails:send`, or
 * `emails:send` and `emails:read`.
 *
 * A development key sends test email that is recorded in Email Activity and
 * never delivered. Retry an `EmailUnavailableError` with the same
 * `idempotencyKey` and the same input: for 24 hours from the key's first
 * attempt it returns the same email, and after them it can start a new send.
 * Any key `sendEmail` does not take throws a `TypeError` naming it.
 */
export async function sendEmail(
  input: SendEmailInput,
  options: EmailClientOptions = {},
): Promise<SentEmail> {
  // The Admin client checks the key's length and characters. It skips a
  // missing header, so a key that is not a string is refused here.
  if (typeof input.idempotencyKey !== 'string') {
    throw new TypeError('idempotencyKey must be 1 to 255 visible ASCII characters.');
  }
  const body = sendBody(input);
  return callEmail(
    SEND,
    options,
    (admin) => admin.sendEmail({ header: { 'Idempotency-Key': input.idempotencyKey }, body }),
    decodeSentEmail,
  );
}

/**
 * Read one email this environment sent or scheduled, with its delivery
 * events. Returns null when this environment has no such email, including an
 * email of the other environment. Needs a secret key with `emails:read`.
 */
export async function getEmail(
  emailId: string,
  options: EmailClientOptions = {},
): Promise<Email | null> {
  validateEmailId(emailId);
  return callEmail<unknown, Email | null>(
    LOOKUP,
    options,
    (admin) => admin.getEmail({ path: { emailId } }),
    decodeEmail,
    (error) => {
      if (error instanceof AuthOwlAdminApiError && error.status === 404 && error.code === 'NOT_FOUND') {
        return null;
      }
      throw emailFailure(error, LOOKUP);
    },
  );
}

/**
 * Cancel a scheduled email before it starts sending. Cancelling one that is
 * already cancelled answers the same. Throws `EmailSendError` with
 * `EMAIL_SCHEDULE_NOT_CANCELLABLE` once sending has started, and with
 * `NOT_FOUND` when this environment has no such email.
 */
export async function cancelScheduledEmail(
  emailId: string,
  options: EmailClientOptions = {},
): Promise<CancelledEmail> {
  validateEmailId(emailId);
  return callEmail(
    CANCEL,
    options,
    (admin) => admin.cancelScheduledEmail({ path: { emailId } }),
    decodeCancelledEmail,
  );
}

export { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from './codes';
export type {
  CancelledEmail,
  Email,
  EmailAddresses,
  EmailClientOptions,
  EmailEnvironmentType,
  EmailEvent,
  SendEmailContentInput,
  SendEmailInput,
  SendEmailTemplateInput,
  SentEmail,
} from './wire';
