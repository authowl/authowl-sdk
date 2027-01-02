import {
  AuthOwlAdminApiError,
  AuthOwlAdminNetworkError,
} from '@authowl/core/server';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from './codes';
import {
  CODE_LIMIT,
  EMAIL_CONFIGURATION_CODES,
  EMAIL_UNAVAILABLE_CODES,
  isConfigurationCode,
} from './error-classes';
import {
  EmailSendError,
  EmailUnavailableError,
  cancelScheduledEmail,
  getEmail,
  sendEmail,
  type SendEmailInput,
} from './server';
import { decodeSentEmail } from './wire';

vi.mock('./wire', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- The mock preserves runtime exports.
  const original = (await importOriginal()) as typeof import('./wire');
  return { ...original, decodeSentEmail: vi.fn(original.decodeSentEmail) };
});

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const SECRET_KEY = ['sk_test', PROJECT_ID, 'emailserverkeyfixture'].join('_');
const OTHER_SECRET_KEY = ['sk_test', PROJECT_ID, 'generalserverkeyfixture'].join('_');
const API_URL = 'https://auth.example.test';
const EMAIL_ID = '5f0c2a8e-3b1d-4c6e-9a7f-2d4b6e8f0a1c';
const TEMPLATE_ID = '8a6d2c4e-1f3b-4d5a-8c7e-9b0a1d2e3f4a';
const SEND_URL = `${API_URL}/api/v1/emails`;
const UNCONFIRMED = 'An earlier attempt with this Idempotency-Key is unconfirmed, so this email may already be sent. '
  + 'Retry with the same Idempotency-Key, never a new one.';
const SEND_UNAVAILABLE = 'Email is unavailable, and the email may already be sent. '
  + "Retry with the same idempotency key and the same input, within 24 hours of the key's first attempt.";
const IN_PROGRESS = 'An earlier request with this idempotency key is still being sent. '
  + 'Retry with the same idempotency key and the same input after retryAfterSeconds.';
const ACTIVITY_STEP = 'Look for the email in Email Activity before you send it under a new idempotency key.';
// The codes an EmailSendError carries with no flag: INVALID_REQUEST needs one.
const REFUSAL_CODES = EMAIL_SEND_ERROR_CODES.filter((code) => !isConfigurationCode(code));

// Each code's status as AuthOwl registers it (lib/errors/reference.json).
const STATUS: Readonly<Record<string, number>> = {
  IDEMPOTENCY_KEY_REUSED: 409,
  EMAIL_SEND_UNCONFIRMED: 409,
  PAYLOAD_TOO_LARGE: 413,
  EMAIL_NOT_CONNECTED: 409,
  EMAIL_SENDING_PAUSED: 409,
  EMAIL_LIVE_SENDING_NOT_ENABLED: 409,
  EMAIL_FROM_DOMAIN_NOT_VERIFIED: 422,
  EMAIL_RECIPIENT_SUPPRESSED: 409,
  EMAIL_TEMPLATE_NOT_FOUND: 404,
  EMAIL_REJECTED: 422,
  EMAIL_TRANSPORT_NOT_READY: 409,
  EMAIL_SENDING_DAILY_CAP_REACHED: 429,
  EMAIL_SENDING_MONTHLY_CAP_REACHED: 403,
  EMAIL_SCHEDULE_LIMIT_REACHED: 409,
  EMAIL_SCHEDULE_NOT_CANCELLABLE: 409,
  NOT_FOUND: 404,
  EMAIL_SEND_IN_PROGRESS: 409,
  EMAIL_UNAVAILABLE: 503,
  EMAIL_RATE_LIMITED: 429,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  INVALID_REQUEST: 400,
  INSUFFICIENT_SCOPE: 403,
  INVALID_SECRET_KEY: 401,
  SECRET_KEY_REQUIRED: 401,
};

const accepted = {
  id: EMAIL_ID,
  status: 'accepted',
  scheduledAt: null,
  environmentId: PROJECT_ID,
  environmentType: 'production',
} as const;

const scheduled = {
  ...accepted,
  status: 'scheduled',
  scheduledAt: '2026-12-07T09:00:00.000Z',
} as const;

const delivered = {
  id: EMAIL_ID,
  status: 'delivered',
  settled: true,
  from: 'Acme <hello@acme.example>',
  to: ['mona@example.com'],
  cc: [],
  bcc: [],
  replyTo: null,
  subject: 'Your receipt',
  templateId: null,
  scheduledAt: null,
  createdAt: '2026-12-06T09:00:00.000Z',
  sentAt: null,
  events: [{ type: 'delivery', occurredAt: '2026-12-06T09:00:02.000Z' }],
  environmentId: PROJECT_ID,
  environmentType: 'development',
} as const;

const receipt: SendEmailInput = {
  from: 'Acme <hello@acme.example>',
  to: 'mona@example.com',
  subject: 'Your receipt',
  text: 'Thanks for your order.',
  idempotencyKey: 'receipt-42',
};

function options(fetch: typeof globalThis.fetch) {
  return { secretKey: SECRET_KEY, apiUrl: API_URL, fetch };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function replying(make: () => Response) {
  return vi.fn<typeof globalThis.fetch>(async () => make());
}

function sentBody(fetch: ReturnType<typeof replying>): Record<string, unknown> {
  return JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
}

function problem(
  code: string,
  input: Readonly<{
    status?: number;
    detail?: string;
    headers?: Record<string, string>;
    /** Extension members of the problem body, such as `unconfirmed`. */
    members?: Record<string, unknown>;
  }> = {},
): Response {
  const status = input.status ?? STATUS[code] ?? 400;
  return new Response(JSON.stringify({
    type: `https://authowl.dev/docs/errors/${code.toLowerCase()}`,
    title: 'Request refused',
    status,
    detail: input.detail ?? `The fixed sentence for ${code}.`,
    instance: 'urn:authowl:request:req-email',
    code,
    ...input.members,
  }), {
    status,
    headers: {
      'content-type': 'application/problem+json',
      'x-request-id': 'req-email',
      ...input.headers,
    },
  });
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('Expected the call to reject.');
    },
    (error: unknown) => error,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('sendEmail', () => {
  it('sends one request with the key, the idempotency header and the named fields', async () => {
    const fetch = replying(() => json(accepted));
    const sent = await sendEmail(receipt, options(fetch));

    expect(sent).toEqual(accepted);
    expect(Object.isFrozen(sent)).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(SEND_URL);
    expect(init?.method).toBe('POST');
    expect(init?.cache).toBe('no-store');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(headers.get('idempotency-key')).toBe('receipt-42');
    expect(headers.get('content-type')).toBe('application/json');
    expect(sentBody(fetch)).toEqual({
      from: 'Acme <hello@acme.example>',
      to: 'mona@example.com',
      subject: 'Your receipt',
      text: 'Thanks for your order.',
    });
  });

  it('sends every field it takes, by its name on the wire', async () => {
    const fetch = replying(() => json(accepted));
    const input = {
      from: 'hello@acme.example',
      to: ['mona@example.com', 'omar@example.com'],
      cc: 'audit@acme.example',
      bcc: ['archive@acme.example'],
      replyTo: 'support@acme.example',
      templateId: TEMPLATE_ID,
      variables: { name: 'Mona' },
      idempotencyKey: 'welcome-7',
    };

    await sendEmail(input, options(fetch));

    expect(sentBody(fetch)).toEqual({
      from: 'hello@acme.example',
      to: ['mona@example.com', 'omar@example.com'],
      cc: 'audit@acme.example',
      bcc: ['archive@acme.example'],
      replyTo: 'support@acme.example',
      templateId: TEMPLATE_ID,
      variables: { name: 'Mona' },
    });
  });

  it('refuses an input key it does not take, naming the keys and never their values', async () => {
    const fetch = replying(() => json(accepted));
    const input = {
      ...receipt,
      attachments: [{ filename: 'invoice.pdf', content: 'JVBERi0=' }],
      headers: { 'X-Priority': '1' },
      tags: ['welcome'],
      secretKey: OTHER_SECRET_KEY,
      environment: 'production',
    };

    const error = await rejection(sendEmail(input, options(fetch)));

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(
      /^sendEmail does not take attachments, headers, tags, secretKey, environment, so this call sent nothing\. It takes from, /,
    );
    expect((error as Error).message).not.toContain(OTHER_SECRET_KEY);
    expect((error as Error).message).not.toContain('invoice.pdf');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a misspelled schedule', { scheduled_at: '2026-12-07T09:00:00Z' }, 'scheduled_at'],
    ['an unknown key holding undefined', { scheduled_at: undefined }, 'scheduled_at'],
    ['a misspelled reply address', { reply_to: 'support@acme.example' }, 'reply_to'],
  ])('refuses %s instead of sending the email now', async (_case, extra, name) => {
    const fetch = replying(() => json(accepted));

    await expect(sendEmail({ ...receipt, ...extra } as SendEmailInput, options(fetch)))
      .rejects.toThrow(new TypeError(
        `sendEmail does not take ${name}, so this call sent nothing. It takes from, to, cc, bcc, replyTo, subject, `
        + 'html, text, templateId, variables, scheduledAt, idempotencyKey.',
      ));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('names at most 10 unknown keys, each cut to 64 characters with no control or format characters', async () => {
    const fetch = replying(() => json(accepted));
    const attacker = `scheduled_at\u202e\u200b\n[ERROR] forged ${'x'.repeat(100)}`;
    const extra: Record<string, unknown> = { [attacker]: 1 };
    for (let index = 0; index < 12; index++) extra[`extra${index}`] = index;

    const error = await rejection(sendEmail({ ...receipt, ...extra } as SendEmailInput, options(fetch)));

    expect(error).toBeInstanceOf(TypeError);
    const message = (error as Error).message;
    const name = `scheduled_at [ERROR] forged ${'x'.repeat(64 - 3 - 'scheduled_at [ERROR] forged '.length)}...`;
    expect(name).toHaveLength(64);
    expect(message).toBe(
      `sendEmail does not take ${name}, extra0, extra1, extra2, extra3, extra4, extra5, extra6, extra7, extra8 `
      + 'and 3 more, so this call sent nothing. It takes from, to, cc, bcc, replyTo, subject, html, text, '
      + 'templateId, variables, scheduledAt, idempotencyKey.',
    );
    expect(message).not.toMatch(/[\n\u200b\u202e]/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends both kinds of field when a call mixes them, so AuthOwl refuses it', async () => {
    const fetch = replying(() => problem('INVALID_REQUEST', { detail: 'The subject field is invalid.' }));
    const mixed = { ...receipt, templateId: TEMPLATE_ID } as unknown as SendEmailInput;

    const error = await rejection(sendEmail(mixed, options(fetch)));

    expect(sentBody(fetch)).toMatchObject({ subject: 'Your receipt', templateId: TEMPLATE_ID });
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain('The subject field is invalid.');
  });

  it.each([
    ['a Date', new Date('2026-12-07T09:00:00Z'), '2026-12-07T09:00:00.000Z'],
    ['a string, unchanged', '2026-12-07T11:00:00+02:00', '2026-12-07T11:00:00+02:00'],
  ] as const)('schedules with %s and reads the 202', async (_case, at, wire) => {
    const fetch = replying(() => json(scheduled, 202));

    await expect(sendEmail({ ...receipt, scheduledAt: at }, options(fetch)))
      .resolves.toEqual(scheduled);
    expect(sentBody(fetch).scheduledAt).toBe(wire);
  });

  it('refuses an invalid Date before the call', async () => {
    const fetch = replying(() => json(scheduled, 202));

    await expect(sendEmail({ ...receipt, scheduledAt: new Date('not a date') }, options(fetch)))
      .rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, 42, null])('refuses an idempotency key that is %s before the call', async (key) => {
    const fetch = replying(() => json(accepted));

    await expect(sendEmail(
      { ...receipt, idempotencyKey: key as unknown as string },
      options(fetch),
    )).rejects.toThrow('idempotencyKey must be 1 to 255 visible ASCII characters.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['', 'k'.repeat(256), 'receipt 42', 'receipt-١'])(
    'lets the Admin client refuse the idempotency key %j before the call',
    async (key) => {
      const fetch = replying(() => json(accepted));

      await expect(sendEmail({ ...receipt, idempotencyKey: key }, options(fetch)))
        .rejects.toThrow(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('reads AUTHOWL_EMAIL_SECRET_KEY and AUTHOWL_API_URL', async () => {
    vi.stubEnv('AUTHOWL_EMAIL_SECRET_KEY', SECRET_KEY);
    vi.stubEnv('AUTHOWL_API_URL', 'https://env.example.test');
    vi.stubEnv('AUTHOWL_SECRET_KEY', OTHER_SECRET_KEY);
    const fetch = replying(() => json(accepted));

    await sendEmail(receipt, { fetch });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://env.example.test/api/v1/emails');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
  });

  it('never falls back to AUTHOWL_SECRET_KEY', async () => {
    vi.stubEnv('AUTHOWL_EMAIL_SECRET_KEY', undefined);
    vi.stubEnv('AUTHOWL_SECRET_KEY', OTHER_SECRET_KEY);
    vi.stubEnv('AUTHOWL_API_URL', API_URL);
    const fetch = replying(() => json(accepted));

    for (const call of [
      () => sendEmail(receipt, { fetch }),
      () => getEmail(EMAIL_ID, { fetch }),
      () => cancelScheduledEmail(EMAIL_ID, { fetch }),
    ]) {
      const error = await rejection(call());
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toContain('Set AUTHOWL_EMAIL_SECRET_KEY or pass secretKey');
      expect((error as Error).message).toContain('AUTHOWL_SECRET_KEY is never read');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('needs the API URL', async () => {
    vi.stubEnv('AUTHOWL_API_URL', undefined);
    const fetch = replying(() => json(accepted));

    await expect(sendEmail(receipt, { secretKey: SECRET_KEY, fetch }))
      .rejects.toThrow('sendEmail needs your AuthOwl API URL. Set AUTHOWL_API_URL or pass apiUrl.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses to run in a browser document', async () => {
    vi.stubGlobal('window', { document: {} });
    const fetch = replying(() => json(accepted));

    await expect(sendEmail(receipt, options(fetch))).rejects.toThrow('must not be called in a browser');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('treats an answer outside the contract as an outage', async () => {
    const fetch = replying(() => json({ ...accepted, status: 'queued' }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailUnavailableError);
    expect((error as Error).message).toBe(SEND_UNAVAILABLE);
    expect((error as Error).cause).toBeInstanceOf(AuthOwlAdminNetworkError);
  });

  it('treats an answer its decoder refuses as an outage', async () => {
    vi.mocked(decodeSentEmail).mockImplementationOnce(() => {
      throw new TypeError('AuthOwl returned an email answer this SDK cannot read.');
    });
    const fetch = replying(() => json(accepted));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailUnavailableError);
    expect((error as EmailUnavailableError).retryAfterSeconds).toBeNull();
    expect((error as Error).cause).toBeInstanceOf(TypeError);
  });

  it('never retries', async () => {
    const fetch = replying(() => problem('EMAIL_UNAVAILABLE', { headers: { 'retry-after': '5' } }));

    await expect(sendEmail(receipt, options(fetch))).rejects.toBeInstanceOf(EmailUnavailableError);
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('error classes', () => {
  it.each(REFUSAL_CODES.map((code) => [code]))(
    'throws EmailSendError for %s with its status, request id and AuthOwl detail',
    async (code: EmailSendErrorCode) => {
      const fetch = replying(() => problem(code, { headers: { 'retry-after': '3' } }));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toBeInstanceOf(EmailSendError);
      expect(error).toMatchObject({
        name: 'EmailSendError',
        code,
        status: STATUS[code],
        detail: `The fixed sentence for ${code}.`,
        unconfirmed: code === 'EMAIL_SEND_UNCONFIRMED',
        retryAfterSeconds: 3,
        requestId: 'req-email',
      });
      const message = `AuthOwl refused the email request with ${code}. The fixed sentence for ${code}.`;
      expect((error as Error).message)
        .toBe(code === 'EMAIL_SEND_UNCONFIRMED' ? `${message} ${ACTIVITY_STEP}` : message);
      expect((error as Error).cause).toBeInstanceOf(AuthOwlAdminApiError);
    },
  );

  it.each(EMAIL_SEND_ERROR_CODES.map((code) => [code]))(
    'throws EmailSendError for %s flagged unconfirmed, with the flag and the earlier attempt detail',
    async (code: EmailSendErrorCode) => {
      const fetch = replying(() => problem(code, { detail: UNCONFIRMED, members: { unconfirmed: true } }));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toBeInstanceOf(EmailSendError);
      expect(error).toMatchObject({ code, status: STATUS[code], unconfirmed: true, detail: UNCONFIRMED });
    },
  );

  it('keeps a flagged INVALID_REQUEST a refusal the caller can read, so it keeps the same key', async () => {
    const fetch = replying(() => problem('INVALID_REQUEST', { detail: UNCONFIRMED, members: { unconfirmed: true } }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({
      name: 'EmailSendError',
      code: 'INVALID_REQUEST',
      status: 400,
      unconfirmed: true,
      detail: UNCONFIRMED,
      requestId: 'req-email',
    });
    expect((error as Error).message).toBe(`AuthOwl refused the email request with INVALID_REQUEST. ${UNCONFIRMED}`);
  });

  it.each([
    ['absent', undefined],
    ['false', false],
    ['the string "true"', 'true'],
  ])('keeps an INVALID_REQUEST whose flag is %s a TypeError naming the field', async (_case, unconfirmed) => {
    const fetch = replying(() => problem('INVALID_REQUEST', {
      detail: 'The to field is invalid.',
      members: unconfirmed === undefined ? {} : { unconfirmed },
    }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(EmailSendError);
    expect((error as Error).message)
      .toBe('AuthOwl rejected the email request with INVALID_REQUEST. The to field is invalid.');
  });

  it.each([
    ['true', true, true],
    ['absent', undefined, false],
    ['false', false, false],
    ['the string "true"', 'true', false],
    ['1', 1, false],
  ])('reads the unconfirmed member when it is %s', async (_case, unconfirmed, expected) => {
    const fetch = replying(() => problem('EMAIL_RECIPIENT_SUPPRESSED', {
      members: unconfirmed === undefined ? {} : { unconfirmed },
    }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailSendError);
    expect((error as EmailSendError).unconfirmed).toBe(expected);
  });

  it.each([undefined, false])(
    'keeps EMAIL_SEND_UNCONFIRMED unconfirmed when the member is %s, with the Email Activity step',
    async (unconfirmed) => {
      const fetch = replying(() => problem('EMAIL_SEND_UNCONFIRMED', {
        members: unconfirmed === undefined ? {} : { unconfirmed },
      }));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toMatchObject({ name: 'EmailSendError', code: 'EMAIL_SEND_UNCONFIRMED', unconfirmed: true });
      expect((error as Error).message).toMatch(new RegExp(`${ACTIVITY_STEP}$`));
    },
  );

  it.each([undefined, true, false])(
    'retries EMAIL_SEND_IN_PROGRESS as an outage with its wait whatever the member (%s)',
    async (unconfirmed) => {
      const fetch = replying(() => problem('EMAIL_SEND_IN_PROGRESS', {
        headers: { 'retry-after': '4' },
        members: unconfirmed === undefined ? {} : { unconfirmed },
      }));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toBeInstanceOf(EmailUnavailableError);
      expect(error).not.toBeInstanceOf(EmailSendError);
      expect(error).toMatchObject({ retryAfterSeconds: 4 });
      expect((error as Error).message).toBe(
        `${IN_PROGRESS} AuthOwl answered EMAIL_SEND_IN_PROGRESS: The fixed sentence for EMAIL_SEND_IN_PROGRESS.`,
      );
    },
  );

  it('shows at most 500 characters of the detail, with no control characters', async () => {
    const detail = `Line one.\r\nLine two.\u0000\u001b[31m\u2028${'x'.repeat(600)}`;
    const fetch = replying(() => problem('EMAIL_REJECTED', { detail }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    const shown = (error as EmailSendError).detail!;
    expect(shown).toHaveLength(500);
    expect(shown).toMatch(/^Line one\. {2}Line two\. {2}\[31m x+\.\.\.$/);
    expect((error as Error).message).toBe(`AuthOwl refused the email request with EMAIL_REJECTED. ${shown}`);
    expect(((error as Error).cause as AuthOwlAdminApiError).problem.detail).toBe(detail);
  });

  it('drops bidi and zero-width format characters from the detail', async () => {
    const fetch = replying(() => problem('EMAIL_REJECTED', { detail: 'Rejected\u202e by\u200b \u2066Hitsend\u2069.' }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toMatchObject({ detail: 'Rejected by Hitsend.' });
  });

  it('shows only the head of a long detail, and marks it cut', async () => {
    const fetch = replying(() => problem('EMAIL_REJECTED', { detail: `${'\u200b'.repeat(3_000)}Hidden tail.` }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toMatchObject({ detail: '...' });
    expect((error as Error).message).not.toContain('Hidden tail.');
  });

  it('caps a detail near the 1 MiB answer limit at 500 characters', async () => {
    const fetch = replying(() => problem('EMAIL_REJECTED', { detail: 'd'.repeat(900_000) }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect((error as EmailSendError).detail).toBe(`${'d'.repeat(497)}...`);
  });

  it('keeps detail null when AuthOwl gives none', async () => {
    const fetch = replying(() => problem('EMAIL_REJECTED', { detail: ' \n ' }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toMatchObject({ detail: null });
    expect((error as Error).message).toBe('AuthOwl refused the email request with EMAIL_REJECTED.');
  });

  it.each([
    ['an outage', 409, EmailUnavailableError],
    ['a key problem', 401, TypeError],
  ] as const)('cuts an unknown code to the longest known one, with no control characters, in %s', async (_case, status, type) => {
    const code = `EMAIL_NEW\n${'Z'.repeat(80)}`;
    const fetch = replying(() => problem(code, { status, detail: 'Fixed.\nForged log line.' }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(type);
    const shownCode = `EMAIL_NEW ${'Z'.repeat(CODE_LIMIT - 13)}...`;
    expect(shownCode).toHaveLength(CODE_LIMIT);
    expect((error as Error).message).toContain(`${shownCode}`);
    expect((error as Error).message).toContain('Fixed. Forged log line.');
    expect((error as Error).message).not.toMatch(/[\n\r]/);
  });

  it.each(EMAIL_UNAVAILABLE_CODES.map((code) => [code]))(
    'throws EmailUnavailableError for %s with its retry delay',
    async (code) => {
      const fetch = replying(() => problem(code, { headers: { 'retry-after': '7' } }));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toBeInstanceOf(EmailUnavailableError);
      expect(error).toMatchObject({ name: 'EmailUnavailableError', retryAfterSeconds: 7 });
      const lead = code === 'EMAIL_SEND_IN_PROGRESS' ? IN_PROGRESS : SEND_UNAVAILABLE;
      expect((error as Error).message)
        .toBe(`${lead} AuthOwl answered ${code}: The fixed sentence for ${code}.`);
      expect((error as Error).cause).toBeInstanceOf(AuthOwlAdminApiError);
    },
  );

  it.each(EMAIL_CONFIGURATION_CODES.map((code) => [code]))(
    'throws TypeError for %s with AuthOwl detail and the cause',
    async (code) => {
      const fetch = replying(() => problem(code));

      const error = await rejection(sendEmail(receipt, options(fetch)));

      expect(error).toBeInstanceOf(TypeError);
      expect(error).not.toBeInstanceOf(EmailSendError);
      expect((error as Error).message).toContain(code);
      expect((error as Error).message).toContain(`The fixed sentence for ${code}.`);
      expect((error as Error).cause).toBeInstanceOf(AuthOwlAdminApiError);
    },
  );

  it('keeps the daily cap a refusal with the wait to 00:00 UTC, never a short rate limit', async () => {
    const fetch = replying(() => problem('EMAIL_SENDING_DAILY_CAP_REACHED', { headers: { 'retry-after': '52000' } }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).not.toBeInstanceOf(EmailUnavailableError);
    expect(error).toMatchObject({ status: 429, retryAfterSeconds: 52_000 });
  });

  it.each([
    ['EMAIL_SENDING_MONTHLY_CAP_REACHED', 403],
    ['EMAIL_TEMPLATE_NOT_FOUND', 404],
  ] as const)('keeps %s (%i) a refusal by its code', async (code, status) => {
    const fetch = replying(() => problem(code));

    await expect(sendEmail(receipt, options(fetch))).rejects.toMatchObject({
      name: 'EmailSendError',
      code,
      status,
    });
  });

  it('names the dedicated key when the scope is refused', async () => {
    const detail = 'This operation requires a dedicated key whose scopes are only emails:send, emails:read.';
    const fetch = replying(() => problem('INSUFFICIENT_SCOPE', { detail }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe(
      `This AuthOwl secret key cannot make the email request. ${detail} `
      + 'Sending and cancelling email need a secret key whose scopes are only emails:send, or emails:send and emails:read. '
      + "A key's scopes are fixed when it is created: create a new secret key.",
    );
  });

  it.each([
    ['EMAIL_RECIPIENT_SUPPRESSED', EmailSendError],
    ['EMAIL_NOT_CONNECTED', EmailSendError],
    ['INVALID_REQUEST', EmailSendError],
    ['EMAIL_RATE_LIMITED', EmailUnavailableError],
    ['EMAIL_UNAVAILABLE', EmailUnavailableError],
  ] as const)('carries the flagged unconfirmed earlier attempt on %s', async (code, type) => {
    const fetch = replying(() => problem(code, {
      detail: UNCONFIRMED,
      headers: { 'retry-after': '5' },
      members: { unconfirmed: true },
    }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(type);
    if (error instanceof EmailSendError) expect(error.unconfirmed).toBe(true);
    expect((error as Error).message).toContain(UNCONFIRMED);
    expect((error as Error).message).not.toMatch(/nothing was sent/i);
  });

  it('carries the field AuthOwl names in an invalid request', async () => {
    const fetch = replying(() => problem('INVALID_REQUEST', { detail: 'The to field is invalid.' }));

    await expect(sendEmail(receipt, options(fetch))).rejects.toThrow(
      'AuthOwl rejected the email request with INVALID_REQUEST. The to field is invalid.',
    );
  });

  it.each([
    ['7', 7],
    ['0', 1],
    ['86401', 86_400],
    ['Sun, 06 Dec 2026 10:00:00 GMT', null],
    [undefined, null],
  ])('reads Retry-After %j as %j seconds', async (header, expected) => {
    const fetch = replying(() => problem('EMAIL_RATE_LIMITED', {
      headers: header === undefined ? {} : { 'retry-after': header },
    }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect((error as EmailUnavailableError).retryAfterSeconds).toBe(expected);
  });

  it('takes the wait from Retry-After, never from the key bucket headers', async () => {
    const fetch = replying(() => problem('RATE_LIMITED', {
      headers: {
        'retry-after': '9',
        'x-ratelimit-limit': '100',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '60',
      },
    }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toMatchObject({ name: 'EmailUnavailableError', retryAfterSeconds: 9 });
  });

  it('treats a network failure as an outage with no retry delay', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(`socket closed ${SECRET_KEY}`));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(EmailUnavailableError);
    expect(error).toMatchObject({ retryAfterSeconds: null });
    expect((error as Error).message).toBe(SEND_UNAVAILABLE);
    expect((error as Error).cause).toBeInstanceOf(AuthOwlAdminNetworkError);
    expect((error as Error).message).not.toContain(SECRET_KEY);
  });

  it.each([
    ['a codeless 502', () => new Response('bad gateway', { status: 502 })],
    ['a 5xx naming a refusal code', () => problem('EMAIL_REJECTED', { status: 500 })],
    ['a code this version does not know', () => problem('EMAIL_SOMETHING_NEW', { status: 409 })],
    ['an edge 404 with no problem body', () => new Response('<html>not found</html>', { status: 404 })],
  ])('treats %s as an outage', async (_case, make) => {
    const fetch = replying(make);

    await expect(sendEmail(receipt, options(fetch))).rejects.toBeInstanceOf(EmailUnavailableError);
  });

  it.each([
    ['KEY_REVOKED'],
    ['EMAIL_RECIPIENT_SUPPRESSED'],
    ['EMAIL_SEND_UNCONFIRMED'],
    ['RATE_LIMITED'],
  ])('treats any 401 as a key problem, even with %s', async (code) => {
    const fetch = replying(() => problem(code, { status: 401, members: { unconfirmed: true } }));

    const error = await rejection(sendEmail(receipt, options(fetch)));

    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(EmailSendError);
    expect((error as Error).message).toContain(`AuthOwl rejected the secret key with ${code}.`);
  });
});

describe('getEmail', () => {
  it('reads one email and its events', async () => {
    const fetch = replying(() => json(delivered));

    const email = await getEmail(EMAIL_ID, options(fetch));

    expect(email).toEqual(delivered);
    expect(Object.isFrozen(email)).toBe(true);
    expect(Object.isFrozen(email?.events)).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${API_URL}/api/v1/emails/${EMAIL_ID}`);
    expect(init?.method).toBe('GET');
  });

  it('returns null when this environment has no such email', async () => {
    const fetch = replying(() => problem('NOT_FOUND'));

    await expect(getEmail(EMAIL_ID, options(fetch))).resolves.toBeNull();
  });

  it('returns null for NOT_FOUND only on a 404', async () => {
    const fetch = replying(() => problem('NOT_FOUND', { status: 410 }));

    await expect(getEmail(EMAIL_ID, options(fetch))).rejects.toMatchObject({
      name: 'EmailSendError',
      code: 'NOT_FOUND',
      status: 410,
    });
  });

  it('treats a 404 that is not AuthOwl NOT_FOUND as an outage, not a missing email', async () => {
    const fetch = replying(() => new Response('<html>not found</html>', { status: 404 }));

    const error = await rejection(getEmail(EMAIL_ID, options(fetch)));

    expect(error).toBeInstanceOf(EmailUnavailableError);
    expect((error as Error).message).toMatch(/^Email is unavailable\. Retry the lookup\./);
  });

  it('refuses an empty id before the call', async () => {
    const fetch = replying(() => json(delivered));

    await expect(getEmail('', options(fetch))).rejects.toThrow('emailId must be a non-empty string.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('names emails:read when the scope is refused', async () => {
    const fetch = replying(() => problem('INSUFFICIENT_SCOPE', {
      detail: 'This operation requires the emails:read scope.',
    }));

    await expect(getEmail(EMAIL_ID, options(fetch))).rejects.toThrow(
      'Reading an email needs a secret key with the emails:read scope.',
    );
  });

  it('asks for a retry of the lookup, not of a send', async () => {
    const fetch = replying(() => problem('EMAIL_UNAVAILABLE', { headers: { 'retry-after': '5' } }));

    const error = await rejection(getEmail(EMAIL_ID, options(fetch)));

    expect(error).toMatchObject({ name: 'EmailUnavailableError', retryAfterSeconds: 5 });
    expect((error as Error).message).not.toContain('idempotency');
  });
});

describe('cancelScheduledEmail', () => {
  it('cancels a schedule with no idempotency header', async () => {
    const cancelled = {
      id: EMAIL_ID,
      status: 'cancelled',
      environmentId: PROJECT_ID,
      environmentType: 'production',
    } as const;
    const fetch = replying(() => json(cancelled));

    await expect(cancelScheduledEmail(EMAIL_ID, options(fetch))).resolves.toEqual(cancelled);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${API_URL}/api/v1/emails/${EMAIL_ID}/cancel`);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).has('idempotency-key')).toBe(false);
  });

  it.each([
    ['NOT_FOUND', 404],
    ['EMAIL_SCHEDULE_NOT_CANCELLABLE', 409],
  ] as const)('throws EmailSendError for %s', async (code, status) => {
    const fetch = replying(() => problem(code));

    await expect(cancelScheduledEmail(EMAIL_ID, options(fetch))).rejects.toMatchObject({
      name: 'EmailSendError',
      code,
      status,
    });
  });

  it('asks for a retry of the cancel when Email is unavailable', async () => {
    const fetch = replying(() => problem('EMAIL_UNAVAILABLE', { headers: { 'retry-after': '5' } }));

    const error = await rejection(cancelScheduledEmail(EMAIL_ID, options(fetch)));

    expect(error).toMatchObject({ name: 'EmailUnavailableError', retryAfterSeconds: 5 });
    expect((error as Error).message).toMatch(/^Email is unavailable\. Retry the cancel\./);
  });
});
