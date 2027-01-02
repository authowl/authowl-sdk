// The email API's shapes, and the decoders the server entry reads each answer
// with. The Admin client has already held every answer to its OpenAPI schema;
// these copy only the documented fields into frozen objects, so nothing else
// the response carries reaches the caller.

const ENVIRONMENT_TYPES = ['development', 'production'] as const;
const SENT_STATUSES = ['accepted', 'scheduled'] as const;

export type EmailEnvironmentType = typeof ENVIRONMENT_TYPES[number];

export type EmailClientOptions = Readonly<{
  /**
   * A secret key that holds `emails:send`, and `emails:read` to read emails.
   * Defaults to `AUTHOWL_EMAIL_SECRET_KEY`. `AUTHOWL_SECRET_KEY` is never read.
   */
  secretKey?: string;
  /** Your AuthOwl deployment origin. Defaults to `AUTHOWL_API_URL`. */
  apiUrl?: string;
  /** A fetch implementation, for runtimes without a global one and for tests. */
  fetch?: typeof fetch;
}>;

/** One address, or a list of them. */
export type EmailAddresses = string | readonly string[];

type Envelope = Readonly<{
  /** `address` or `Name <address>`. In Production, on a verified sending domain of the project. */
  from: string;
  /** 1 to 50 addresses. `to`, `cc` and `bcc` together hold at most 50. */
  to: EmailAddresses;
  cc?: EmailAddresses;
  bcc?: EmailAddresses;
  /** 1 to 10 addresses. */
  replyTo?: EmailAddresses;
  /**
   * Schedules the email instead of sending it now: a `Date`, or an RFC 3339
   * instant with seconds and an offset, 60 seconds to 30 days ahead. A retry
   * must pass the same instant, so store it instead of computing it again.
   */
  scheduledAt?: string | Date;
  /**
   * 1 to 255 visible ASCII characters, one key per email. The same key and the
   * same input return the same email for 24 hours from the key's first
   * attempt; after that, the key can start a new send. Retry with the same key
   * and the same input inside those 24 hours.
   */
  idempotencyKey: string;
}>;

/** A send with its own content: a subject, and `html`, `text` or both. */
export type SendEmailContentInput = Envelope & Readonly<{
  /** 1 to 998 characters. */
  subject: string;
  /** `html` and `text` hold at most 500,000 bytes together. */
  html?: string;
  text?: string;
  templateId?: never;
  variables?: never;
}>;

/** A send of a template from Email Templates, which supplies the subject and content. */
export type SendEmailTemplateInput = Envelope & Readonly<{
  templateId: string;
  /** Exactly the variables the template declares. */
  variables?: Readonly<Record<string, string>>;
  subject?: never;
  html?: never;
  text?: never;
}>;

export type SendEmailInput = SendEmailContentInput | SendEmailTemplateInput;

export type SentEmail = Readonly<{
  /** The email's ID, also the ID of its row in Email Activity. */
  id: string;
  /**
   * `accepted`: the email was handed to the provider, and delivery is reported
   * later. `scheduled`: it is held until `scheduledAt`.
   */
  status: typeof SENT_STATUSES[number];
  scheduledAt: string | null;
  environmentId: string;
  /** A development environment records test email and never delivers it. */
  environmentType: EmailEnvironmentType;
}>;

export type EmailEvent = Readonly<{
  /**
   * Today one of `send`, `delivery`, `bounce`, `complaint`, `reject` or
   * `rendering_failure`. New values may be added.
   */
  type: string;
  occurredAt: string;
}>;

export type Email = Readonly<{
  id: string;
  /**
   * Today one of `scheduled`, `dispatching`, `cancelled`, `queued`, `sent`,
   * `delivered`, `bounced`, `complained`, `rejected` or `failed`. New values
   * may be added.
   */
  status: string;
  /**
   * `false` while a later status is expected; `true` when none is, so you can
   * stop reading. It never says that an unconfirmed email was not sent: one
   * still `queued` may have been. A late report, such as a complaint after a
   * delivery, can still change the status.
   */
  settled: boolean;
  from: string;
  to: readonly string[];
  cc: readonly string[];
  bcc: readonly string[];
  replyTo: string | null;
  subject: string;
  templateId: string | null;
  scheduledAt: string | null;
  createdAt: string;
  sentAt: string | null;
  events: readonly EmailEvent[];
  environmentId: string;
  environmentType: EmailEnvironmentType;
}>;

export type CancelledEmail = Readonly<{
  id: string;
  status: 'cancelled';
  environmentId: string;
  environmentType: EmailEnvironmentType;
}>;

export function decodeSentEmail(value: unknown): SentEmail {
  const row = record(value);
  return Object.freeze({
    id: string(row.id),
    status: oneOf(row.status, SENT_STATUSES),
    scheduledAt: nullableString(row.scheduledAt),
    environmentId: string(row.environmentId),
    environmentType: oneOf(row.environmentType, ENVIRONMENT_TYPES),
  });
}

export function decodeEmail(value: unknown): Email {
  const row = record(value);
  return Object.freeze({
    id: string(row.id),
    status: string(row.status),
    settled: boolean(row.settled),
    from: string(row.from),
    to: strings(row.to),
    cc: strings(row.cc),
    bcc: strings(row.bcc),
    replyTo: nullableString(row.replyTo),
    subject: string(row.subject),
    templateId: nullableString(row.templateId),
    scheduledAt: nullableString(row.scheduledAt),
    createdAt: string(row.createdAt),
    sentAt: nullableString(row.sentAt),
    events: Object.freeze(array(row.events).map(decodeEvent)),
    environmentId: string(row.environmentId),
    environmentType: oneOf(row.environmentType, ENVIRONMENT_TYPES),
  });
}

export function decodeCancelledEmail(value: unknown): CancelledEmail {
  const row = record(value);
  return Object.freeze({
    id: string(row.id),
    status: oneOf(row.status, ['cancelled'] as const),
    environmentId: string(row.environmentId),
    environmentType: oneOf(row.environmentType, ENVIRONMENT_TYPES),
  });
}

function decodeEvent(value: unknown): EmailEvent {
  const row = record(value);
  return Object.freeze({ type: string(row.type), occurredAt: string(row.occurredAt) });
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid();
  return value as Readonly<Record<string, unknown>>;
}

function array(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) invalid();
  return value;
}

function strings(value: unknown): readonly string[] {
  return Object.freeze(array(value).map(string));
}

function string(value: unknown): string {
  if (typeof value !== 'string') invalid();
  return value;
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') invalid();
  return value;
}

function nullableString(value: unknown): string | null {
  return value === null ? null : string(value);
}

function oneOf<const Values extends readonly string[]>(value: unknown, values: Values): Values[number] {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) invalid();
  return value as Values[number];
}

function invalid(): never {
  throw new TypeError('AuthOwl returned an email answer this SDK cannot read.');
}
