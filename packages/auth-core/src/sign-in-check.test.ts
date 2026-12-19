import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config';
import { createAuthOwlClient } from './client';
import { isOutcomeUnknown } from './http-client';
import { catalogs, resolveServerError } from './i18n/catalog';
import { withSessionTransportIntegration } from './session-integration';
import { SESSION_MINT_TIMEOUT_MS } from './session-request';

/**
 * AO-316. On a starved host the page gave up on a phone OTP verify at the 10 s
 * deadline, the server finished it anyway (12.0 s) and signed the user in, and
 * the page said "That code is invalid or expired." These tests pin all three
 * parts: a verify now waits long enough for that host, a verify it still
 * abandons is reported as what it is, and the client can ask the server what
 * happened and finish the sign-in when it did happen.
 */

const PK = 'pk_live_11111111-1111-1111-1111-111111111111_abcdefghij0123456789';
const API = 'https://auth.example.com';
const TIMESTAMP = '2026-12-19T08:00:00.000Z';
const VERIFIED = {
  status: true,
  sessionCreated: true,
  user: { id: 'phone-user', name: null, phoneNumber: '+201000000000', phoneNumberVerified: true },
};

function sessionWire(id: string) {
  return {
    session: { id, userId: 'phone-user', expiresAt: TIMESTAMP },
    user: {
      id: 'phone-user',
      email: 'phone-user@example.test',
      emailVerified: false,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
    },
  };
}

/** A server that finishes the verify after `finishesAfterMs`, unless the client hangs up first. */
function slowVerify(finishesAfterMs: number) {
  const finished = vi.fn();
  let reached!: () => void;
  const received = new Promise<void>((resolve) => { reached = resolve; });
  const respond = (init: RequestInit | undefined) => new Promise<Response>((resolve, reject) => {
    reached();
    const timer = setTimeout(() => {
      finished();
      resolve(Response.json(VERIFIED));
    }, finishesAfterMs);
    init?.signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    }, { once: true });
  });
  return { respond, received, finished };
}

function project(
  route: (path: string, init: RequestInit | undefined) => Promise<Response> | Response,
) {
  const sessionEstablished = vi.fn(async () => true);
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) =>
    route(new URL(String(input)).pathname, init));
  const client = createAuthOwlClient(resolveConfig({
    publishableKey: PK,
    apiUrl: API,
    fetch: withSessionTransportIntegration(fetchImpl, {
      connect: vi.fn(),
      sessionEstablished,
      sessionEnded: vi.fn(async () => undefined),
    }),
  }));
  const calls = (suffix: string) =>
    fetchImpl.mock.calls.filter(([input]) => String(input).includes(suffix));
  return { client, sessionEstablished, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a sign-in verify the client abandons (AO-316)', () => {
  it('waits out the 12 s a starved host took to answer a verify', async () => {
    vi.useFakeTimers();
    const server = slowVerify(12_000);
    const { client, sessionEstablished } = project((path, init) => {
      if (path.endsWith('/phone-otp/verify')) return server.respond(init);
      return Response.json(null);
    });

    const pending = client.phoneOtp.verify({ phoneNumber: '01000000000', code: '123456' });
    // Preparing the session binding is real crypto, which no fake clock drives,
    // so start the clock only once the request is at the server: its deadline
    // was armed just before it left.
    await server.received;
    await vi.advanceTimersByTimeAsync(12_000);

    await expect(pending).resolves.toMatchObject({ error: null, data: { status: true } });
    expect(server.finished).toHaveBeenCalledOnce();
    expect(sessionEstablished).toHaveBeenCalledOnce();
  });

  it('resolves as an unknown outcome, never as a refusal, when the server answers after the deadline', async () => {
    vi.useFakeTimers();
    const server = slowVerify(SESSION_MINT_TIMEOUT_MS + 2_000);
    const { client, sessionEstablished } = project((path, init) => {
      if (path.endsWith('/phone-otp/verify')) return server.respond(init);
      return Response.json(null);
    });

    const pending = client.phoneOtp.verify({ phoneNumber: '01000000000', code: '123456' });
    // Preparing the session binding is real crypto, which no fake clock drives,
    // so start the clock only once the request is at the server: its deadline
    // was armed just before it left.
    await server.received;
    await vi.advanceTimersByTimeAsync(SESSION_MINT_TIMEOUT_MS);
    const result = await pending;

    expect(result).toMatchObject({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT' },
    });
    // The display policy never turns it into the verify form's refusal.
    for (const locale of ['en', 'ar'] as const) {
      const refusal = catalogs[locale]['phoneOtp.error.invalidCode'];
      expect(resolveServerError(locale, result.error, refusal)).not.toBe(refusal);
    }
    expect(isOutcomeUnknown(result.error)).toBe(true);
    // Nothing claims a session the client never saw.
    expect(sessionEstablished).not.toHaveBeenCalled();

    // The request was cancelled at the deadline, so the late answer is never read.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.finished).not.toHaveBeenCalled();
  });

  it('classifies only transport failures as an unknown outcome', () => {
    for (const code of ['REQUEST_TIMEOUT', 'FETCH_ERROR', 'REQUEST_ABORTED', 'INVALID_RESPONSE', 'RESPONSE_TOO_LARGE']) {
      expect(isOutcomeUnknown({ status: 0, code }), code).toBe(true);
    }
    // The server's own answers are definite, whatever they say.
    expect(isOutcomeUnknown({ status: 400, code: 'INVALID_PHONE_OTP' })).toBe(false);
    expect(isOutcomeUnknown({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe(false);
    expect(isOutcomeUnknown({ status: 0, code: 'SOMETHING_ELSE' })).toBe(false);
    expect(isOutcomeUnknown(null)).toBe(false);
    expect(isOutcomeUnknown(undefined)).toBe(false);
  });
});

describe('recoverSignIn (AO-316)', () => {
  it('finishes the sign-in exactly as a successful verify would when the server did sign the user in', async () => {
    const { client, sessionEstablished, calls } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(sessionWire('session-new'));
      return Response.json(null);
    });

    await expect(client.recoverSignIn()).resolves.toBe('signed-in');

    // The re-check reads past the cookie cache: a cached "signed out" is the
    // very answer it must not trust.
    expect(String(calls('/get-session')[0]?.[0])).toContain('disableCookieCache=true');
    // The framework projection (for example @authowl/next's app-origin cookie)
    // is awaited before this resolves, as it is after a successful verify.
    expect(sessionEstablished).toHaveBeenCalledOnce();
  });

  it('reports signed-out, and finishes nothing, when the server has no session for this browser', async () => {
    const { client, sessionEstablished } = project(() => Response.json(null));

    await expect(client.recoverSignIn()).resolves.toBe('signed-out');
    expect(sessionEstablished).not.toHaveBeenCalled();
  });

  it('reports unknown when the re-check itself gets no answer', async () => {
    const { client, sessionEstablished } = project(() => {
      throw new TypeError('Failed to fetch');
    });

    await expect(client.recoverSignIn()).resolves.toBe('unknown');
    expect(sessionEstablished).not.toHaveBeenCalled();
  });
});
