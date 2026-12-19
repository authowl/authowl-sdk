import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config';
import { createAuthOwlClient } from './client';
import { isOutcomeUnknown } from './http-client';
import { catalogs, resolveServerError } from './i18n/catalog';
import { withSessionTransportIntegration } from './session-integration';
import {
  createSignInAttempts,
  SIGN_IN_NOT_COMPLETED,
  SIGN_IN_UNCONFIRMED,
  type SignInCheckClient,
} from './sign-in-check';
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

describe('checkSignIn (AO-316)', () => {
  it('finishes the sign-in exactly as a successful verify would when the server did sign the user in', async () => {
    const { client, sessionEstablished, calls } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(sessionWire('session-new'));
      return Response.json(null);
    });

    await expect(client.checkSignIn()).resolves.toBe('signed-in');

    // The re-check reads past the cookie cache: a cached "signed out" is the
    // very answer it must not trust.
    expect(String(calls('/get-session')[0]?.[0])).toContain('disableCookieCache=true');
    // The framework projection (for example @authowl/next's app-origin cookie)
    // is awaited before this resolves, as it is after a successful verify.
    expect(sessionEstablished).toHaveBeenCalledOnce();
  });

  it('reports signed-out, and finishes nothing, when the server has no session for this browser', async () => {
    const { client, sessionEstablished } = project(() => Response.json(null));

    await expect(client.checkSignIn()).resolves.toBe('signed-out');
    expect(sessionEstablished).not.toHaveBeenCalled();
  });

  it('reports unknown when the re-check itself gets no answer', async () => {
    const { client, sessionEstablished } = project(() => {
      throw new TypeError('Failed to fetch');
    });

    await expect(client.checkSignIn()).resolves.toBe('unknown');
    expect(sessionEstablished).not.toHaveBeenCalled();
  });

  it('never rejects, even when finishing the sign-in does', async () => {
    const { client, sessionEstablished } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(sessionWire('session-new'));
      return Response.json(null);
    });
    sessionEstablished.mockRejectedValueOnce(new Error('projection failed'));

    await expect(client.checkSignIn()).resolves.toBe('unknown');
  });

  it('accepts only the session of the account the sign-in named', async () => {
    const { client, sessionEstablished } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(sessionWire('session-new'));
      return Response.json(null);
    });

    // Compared as the server stores it: trimmed and case-folded.
    await expect(client.checkSignIn({ email: ' Phone-User@Example.test ' })).resolves.toBe('signed-in');
    expect(sessionEstablished).toHaveBeenCalledOnce();
    // Another account's session is never this attempt's success.
    await expect(client.checkSignIn({ email: 'someone-else@example.test' })).resolves.toBe('unknown');
    // A field the session does not carry cannot be compared.
    await expect(client.checkSignIn({ username: 'phone-user' })).resolves.toBe('unknown');
    expect(sessionEstablished).toHaveBeenCalledOnce();
  });

  it('accepts a username sign-in for the canonical username the server stores, in any case', async () => {
    const plain = sessionWire('session-new');
    // The server keeps the lower-cased canonical form in `username`, the typed one in `displayUsername`.
    const wire = { ...plain, user: { ...plain.user, username: 'mona_1', displayUsername: 'Mona_1' } };
    const { client, sessionEstablished } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(wire);
      return Response.json(null);
    });

    await expect(client.checkSignIn({ username: ' Mona_1 ' })).resolves.toBe('signed-in');
    expect(sessionEstablished).toHaveBeenCalledOnce();
    await expect(client.checkSignIn({ username: 'mona_2' })).resolves.toBe('unknown');
    expect(sessionEstablished).toHaveBeenCalledOnce();
  });

  it('matches a phone number in the spelling the form took against the one the server stores', async () => {
    const phoneOnly = sessionWire('session-new');
    const wire = { ...phoneOnly, user: { ...phoneOnly.user, email: null, phoneNumber: '+201000000000' } };
    const { client } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(wire);
      return Response.json(null);
    });

    for (const spelling of ['01000000000', '+201000000000', '0020 100 000 0000', '+20 (0)100-000-0000']) {
      await expect(client.checkSignIn({ phoneNumber: spelling }), spelling).resolves.toBe('signed-in');
    }
    await expect(client.checkSignIn({ phoneNumber: '01000000001' })).resolves.toBe('unknown');
    await expect(client.checkSignIn({ email: 'phone-user@example.test' })).resolves.toBe('unknown');
  });

  it('compares the stored number as stored, so a legacy national spelling never matches a phone sign-in', async () => {
    const legacy = sessionWire('session-new');
    const wire = { ...legacy, user: { ...legacy.user, email: null, phoneNumber: '01000000000' } };
    const { client, sessionEstablished } = project((path) => {
      if (path.endsWith('/get-session')) return Response.json(wire);
      return Response.json(null);
    });

    // Phone sign-in stores +20...; the server treats a stored 010... as another number.
    for (const spelling of ['01000000000', '+201000000000']) {
      await expect(client.checkSignIn({ phoneNumber: spelling }), spelling).resolves.toBe('unknown');
    }
    expect(sessionEstablished).not.toHaveBeenCalled();
  });
});

describe('createSignInAttempts (AO-316)', () => {
  const timeout = { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' };
  const refusal = { status: 400, code: 'INVALID_OTP', message: 'Invalid code.' };
  const settledSignedOut = { data: null, error: null, isPending: false };

  function fakeClient(
    snapshot: { data: unknown; error: unknown; isPending: boolean },
    ...checks: Array<'signed-in' | 'signed-out' | 'unknown'>
  ) {
    const checkSignIn = vi.fn(async () => checks.shift() ?? 'signed-out');
    return {
      client: { sessionStore: { getSnapshot: () => snapshot }, checkSignIn } as unknown as SignInCheckClient,
      checkSignIn,
    };
  }

  it.each([
    ['still pending', { data: null, error: null, isPending: true }],
    ['after a failed read', { data: null, error: { status: 0, code: 'FETCH_ERROR' }, isPending: false }],
    ['holding a session', { data: { session: {}, user: {} }, error: null, isPending: false }],
  ])('never re-checks when the store at submit is %s', async (_state, snapshot) => {
    const { client, checkSignIn } = fakeClient(snapshot, 'signed-in');
    const onChecking = vi.fn();

    const settled = await createSignInAttempts().begin(client).settle(timeout, onChecking);

    // A session found now may predate the attempt, so the transport copy stands.
    expect(settled).toEqual({ check: null, error: timeout });
    expect(checkSignIn).not.toHaveBeenCalled();
    expect(onChecking).not.toHaveBeenCalled();
  });

  it('reads the store at submit, not when the answer fails', async () => {
    const snapshot = { ...settledSignedOut };
    const { client, checkSignIn } = fakeClient(snapshot, 'signed-in');
    const attempt = createSignInAttempts().begin(client);
    snapshot.isPending = true;

    await expect(attempt.settle(timeout)).resolves.toMatchObject({ check: 'signed-in' });
    expect(checkSignIn).toHaveBeenCalledOnce();
  });

  it('says checking, asks for the named account, and codes a confirmed signed-out', async () => {
    const { client, checkSignIn } = fakeClient(settledSignedOut, 'signed-out');
    const onChecking = vi.fn();

    const settled = await createSignInAttempts()
      .begin(client, { email: 'a@example.test' })
      .settle(timeout, onChecking);

    expect(onChecking).toHaveBeenCalledOnce();
    expect(checkSignIn).toHaveBeenCalledWith({ email: 'a@example.test' });
    expect(settled).toEqual({ check: 'signed-out', error: { status: 0, code: SIGN_IN_NOT_COMPLETED } });
  });

  it('re-asks before a refusal while an earlier outcome is still open, and finishes when it finds the session', async () => {
    const { client, checkSignIn } = fakeClient(settledSignedOut, 'unknown', 'signed-in');
    const attempts = createSignInAttempts();

    await expect(attempts.begin(client).settle(timeout)).resolves.toEqual({
      check: 'unknown',
      error: { status: 0, code: SIGN_IN_UNCONFIRMED },
    });
    const onChecking = vi.fn();
    await expect(attempts.begin(client).settle(refusal, onChecking)).resolves.toMatchObject({ check: 'signed-in' });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
    // The second answer was the server's, so there is nothing to wait for.
    expect(onChecking).not.toHaveBeenCalled();
  });

  it('keeps a refusal the server just gave once it confirms no session, and does not ask again', async () => {
    const { client, checkSignIn } = fakeClient(settledSignedOut, 'unknown', 'signed-out');
    const attempts = createSignInAttempts();

    await attempts.begin(client).settle(timeout);
    await expect(attempts.begin(client).settle(refusal)).resolves.toEqual({ check: 'signed-out', error: refusal });
    await expect(attempts.begin(client).settle(refusal)).resolves.toEqual({ check: null, error: refusal });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
  });

  it('keeps a definite refusal when its re-check gets no answer either, and still asks next time', async () => {
    const lockout = { status: 429, code: 'RATE_LIMITED', message: 'Try again in 15 minutes.' };
    const { client, checkSignIn } = fakeClient(settledSignedOut, 'unknown', 'unknown', 'signed-in');
    const attempts = createSignInAttempts();

    await attempts.begin(client).settle(timeout);
    // Only a confirmed sign-in replaces the server's own answer.
    await expect(attempts.begin(client).settle(lockout)).resolves.toEqual({ check: 'unknown', error: lockout });
    // The outcome is still open, so the next failure asks before it shows anything.
    await expect(attempts.begin(client).settle(refusal)).resolves.toMatchObject({ check: 'signed-in' });
    expect(checkSignIn).toHaveBeenCalledTimes(3);
  });

  it('closes an open outcome once the server answers without an error', async () => {
    const { client, checkSignIn } = fakeClient(settledSignedOut, 'unknown');
    const attempts = createSignInAttempts();

    await attempts.begin(client).settle(timeout);
    attempts.begin(client).answered();
    await expect(attempts.begin(client).settle(refusal)).resolves.toEqual({ check: null, error: refusal });
    expect(checkSignIn).toHaveBeenCalledOnce();
  });

  it('shows a definite refusal as it is when nothing is open', async () => {
    const { client, checkSignIn } = fakeClient(settledSignedOut);

    await expect(createSignInAttempts().begin(client).settle(refusal)).resolves.toEqual({ check: null, error: refusal });
    expect(checkSignIn).not.toHaveBeenCalled();
  });
});
