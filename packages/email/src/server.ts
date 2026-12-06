import {
  AuthOwlAdminApiError,
  AuthOwlAdminNetworkError,
  createAdminClient,
  type AdminClient,
  type AdminOperationInput,
} from '@authowl/core/server';
import type { EmailSendErrorCode } from './codes';
import { isConfigurationCode, isEmailSendErrorCode, isUnavailableCode } from './error-classes';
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
const SEND_UNAVAILABLE_MESSAGE = 'Email is unavailable. Retry with the same idempotency key.';
const SEND_KEY = 'Sending and cancelling email need a secret key whose scopes are only emails:send, or emails:send and emails:read.';
// The body's fields, by their names on the wire. Nothing else the input holds is sent.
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
 * AuthOwl's own explanation. Retry `EMAIL_SEND_IN_PROGRESS` with the same
 * idempotency key after `retryAfterSeconds`. Read the message before acting on
 * any other code: when an earlier attempt with the same key is unconfirmed, it
 * says so, and the email may already be sent.
 */
export class EmailSendError extends Error {
  readonly code: EmailSendErrorCode;
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;

  constructor(input: Readonly<{
    code: EmailSendErrorCode;
    status: number;
    /** AuthOwl's explanation, added to the message. */
    detail?: string;
    retryAfterSeconds?: number | null;
    requestId?: string | null;
    cause?: unknown;
  }>) {
    super(withDetail(`AuthOwl refused the email request with ${input.code}.`, input.detail), {
      cause: input.cause,
    });
    this.name = 'EmailSendError';
    this.code = input.code;
    this.status = input.status;
    this.retryAfterSeconds = input.retryAfterSeconds ?? null;
    this.requestId = input.requestId ?? null;
  }
}

/**
 * Email did not answer, or answered with a rate limit or a server error.
 * Retry a send with the same idempotency key: one key never sends a second
 * email. `retryAfterSeconds` is the server's retry delay when it sent one,
 * otherwise null.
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

function withDetail(message: string, detail: string | undefined): string {
  return detail ? `${message} ${detail}` : message;
}

/**
 * The error a rejected call throws. A code AuthOwl documents decides alone. A
 * network failure, a timeout and any 5xx are an outage; so is a code this
 * version does not know, other than on a 401, because retrying with the same
 * idempotency key never sends a second email.
 */
function emailFailure(error: unknown, call: EmailCall): unknown {
  if (error instanceof AuthOwlAdminNetworkError) {
    return new EmailUnavailableError(error, { message: call.unavailable });
  }
  if (!(error instanceof AuthOwlAdminApiError)) return error;

  const { code, status } = error;
  const detail = error.problem.detail;
  if (status < 500 && isEmailSendErrorCode(code)) {
    return new EmailSendError({
      code,
      status,
      detail,
      retryAfterSeconds: error.retryAfterSeconds,
      requestId: error.requestId ?? null,
      cause: error,
    });
  }
  if (status < 500 && (isConfigurationCode(code) || (status === 401 && !isUnavailableCode(code)))) {
    return configurationError(error, call);
  }
  return new EmailUnavailableError(error, {
    retryAfterSeconds: error.retryAfterSeconds,
    message: `${call.unavailable} AuthOwl answered ${code}${detail ? `: ${detail}` : '.'}`,
  });
}

function configurationError(error: AuthOwlAdminApiError, call: EmailCall): TypeError {
  const detail = error.problem.detail;
  if (error.code === 'INSUFFICIENT_SCOPE') {
    return new TypeError(
      withDetail(`This AuthOwl secret key cannot make the ${call.what} request.`, detail)
        + ` ${call.key} A key's scopes are fixed when it is created: create a new secret key.`,
      { cause: error },
    );
  }
  if (error.status === 401) {
    return new TypeError(
      withDetail(`AuthOwl rejected the secret key with ${error.code}.`, detail) + ` ${call.key}`,
      { cause: error },
    );
  }
  return new TypeError(
    withDetail(`AuthOwl rejected the ${call.what} request with ${error.code}.`, detail),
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
 * The request body: each named field the input holds, and nothing else. A
 * field the send's kind does not take is still sent, so AuthOwl refuses the
 * request instead of an email going out without it.
 */
function sendBody(input: SendEmailInput): SendEmailBody {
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
 * never delivered. Retry an `EmailUnavailableError` and an
 * `EMAIL_SEND_IN_PROGRESS` refusal with the same `idempotencyKey`: one key
 * never sends a second email.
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
      if (error instanceof AuthOwlAdminApiError && error.code === 'NOT_FOUND') return null;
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
