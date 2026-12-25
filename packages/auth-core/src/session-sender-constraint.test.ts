/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://app.tenant.test/" }
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config';
import { createAuthOwlClient, type AuthOwlClient } from './client';
import {
  clearSessionProofKeyMemoryForTests,
  sessionProofKey,
} from './session-proof-client';
import { beginningSession } from './session-request';
import {
  sessionBindingStorageKey,
  sessionTokenStorageKey,
  sessionTokenStore,
} from './session-token';

const API = 'https://auth.authowl.test';
const TOKEN = 'session-value.signature';
let projectCounter = 0;

const freshProject = () =>
  `22222222-2222-4222-8222-${String(++projectCounter).padStart(12, '0')}`;

type RecordedCall = { url: URL; method: string; headers: Headers };

function base64Json(value: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(base64Bytes(value))) as Record<string, unknown>;
}

function base64Bytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

function proofClaims(proof: string): Record<string, unknown> {
  return base64Json(proof.split('.')[1]!);
}

async function expectedHash(value: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  );
  let binary = '';
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function transportEngine(cookieSupported: boolean) {
  const calls: RecordedCall[] = [];
  const engineFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({ url, method, headers });
    if (url.pathname.endsWith('/session/cookie-capability')) {
      if (method === 'POST') return new Response(null, { status: 204 });
      return Response.json({ cookieSupported });
    }
    if (url.pathname.endsWith('/session/abandon')) return new Response(null, { status: 204 });
    if (url.pathname.endsWith('/sign-in/email')) {
      return Response.json(
        { ok: true },
        { headers: cookieSupported ? undefined : { 'set-auth-token': TOKEN } },
      );
    }
    return Response.json({ ok: true });
  }) as typeof fetch;
  return { calls, fetch: engineFetch };
}

function configFor(projectId: string, provided: typeof fetch) {
  return resolveConfig({
    publishableKey: `pk_test_${projectId}_abcdefghijklmnopqrstuvwxyz012345`,
    apiUrl: API,
    fetch: provided,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearSessionProofKeyMemoryForTests();
});

describe('browser session sender constraint', () => {
  it('keeps a cookie-capable browser cookie-only before the session is minted', async () => {
    const projectId = freshProject();
    const engine = transportEngine(true);
    const config = configFor(projectId, engine.fetch);

    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, { method: 'POST' });

    const mint = engine.calls.find((call) => call.url.pathname.endsWith('/sign-in/email'))!;
    expect(mint.headers.has('authorization')).toBe(false);
    expect(mint.headers.has('x-authowl-session-transport')).toBe(false);
    expect(mint.headers.has('x-authowl-session-binding')).toBe(false);
    expect(mint.headers.has('x-authowl-session-proof')).toBe(false);
    expect(localStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
  });

  it('binds bearer delivery before mint and proves every later request', async () => {
    const projectId = freshProject();
    const engine = transportEngine(false);
    const config = configFor(projectId, engine.fetch);

    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email?ignored=1`, { method: 'POST' });
    await config.fetch(`${config.projectBaseURL}/get-session?refresh=1`);
    await config.fetch(`${config.projectBaseURL}/get-session?refresh=2`);

    const mint = engine.calls.find((call) => call.url.pathname.endsWith('/sign-in/email'))!;
    const nonce = mint.headers.get('x-authowl-session-binding')!;
    const mintProof = mint.headers.get('x-authowl-session-proof')!;
    const [protectedHeader, payload, signature] = mintProof.split('.');
    const proofHeader = base64Json(protectedHeader!);
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      proofHeader.jwk as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    expect(await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      base64Bytes(signature!),
      new TextEncoder().encode(`${protectedHeader}.${payload}`),
    )).toBe(true);
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(proofClaims(mintProof)).toMatchObject({
      htm: 'POST',
      htu: `${config.projectBaseURL}/sign-in/email`,
      ath: await expectedHash(nonce),
    });

    const reads = engine.calls.filter((call) => call.url.pathname.endsWith('/get-session'));
    expect(reads).toHaveLength(2);
    for (const read of reads) {
      expect(read.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
      expect(read.headers.has('x-authowl-session-binding')).toBe(false);
      expect(proofClaims(read.headers.get('x-authowl-session-proof')!)).toMatchObject({
        htm: 'GET',
        htu: `${config.projectBaseURL}/get-session`,
        ath: await expectedHash(TOKEN),
      });
    }
    expect(proofClaims(reads[0]!.headers.get('x-authowl-session-proof')!).jti)
      .not.toBe(proofClaims(reads[1]!.headers.get('x-authowl-session-proof')!).jti);
    // jsdom has no IndexedDB. The private key therefore lasts only for this tab,
    // and the token is narrowed to the same lifetime rather than outliving it.
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
    expect(sessionStorage.getItem(sessionBindingStorageKey(projectId))).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('keeps the binding intent through a first factor that returns only a challenge', async () => {
    const projectId = freshProject();
    const calls: RecordedCall[] = [];
    const provided = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({ url, method, headers });
      if (url.pathname.endsWith('/session/cookie-capability')) {
        return method === 'POST'
          ? new Response(null, { status: 204 })
          : Response.json({ cookieSupported: false });
      }
      if (url.pathname.endsWith('/sign-in/email')) {
        return Response.json({ twoFactorRedirect: true }, {
          headers: { 'set-auth-challenge': 'ticket=value' },
        });
      }
      return Response.json({ status: true }, { headers: { 'set-auth-token': TOKEN } });
    }) as typeof fetch;
    const config = configFor(projectId, provided);

    await config.session.prepareSession({ remember: false });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, { method: 'POST' });
    await config.fetch(`${config.projectBaseURL}/two-factor/verify-totp`, { method: 'POST' });

    const first = calls.find((call) => call.url.pathname.endsWith('/sign-in/email'))!;
    const verify = calls.find((call) => call.url.pathname.endsWith('/two-factor/verify-totp'))!;
    expect(verify.headers.get('x-authowl-session-binding'))
      .toBe(first.headers.get('x-authowl-session-binding'));
    expect(proofClaims(verify.headers.get('x-authowl-session-proof')!)).toMatchObject({
      htm: 'POST',
      htu: `${config.projectBaseURL}/two-factor/verify-totp`,
    });
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
    expect(localStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
  });

  it('uses distinct proofs when a bound session mints its replacement', async () => {
    const projectId = freshProject();
    const engine = transportEngine(false);
    const config = configFor(projectId, engine.fetch);
    const mintUrl = `${config.projectBaseURL}/sign-in/email`;
    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });

    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });

    const replacements = engine.calls.filter((call) => call.url.pathname.endsWith('/sign-in/email'));
    const replacement = replacements[1]!;
    const nonce = replacement.headers.get('x-authowl-session-binding')!;
    expect(replacement.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(proofClaims(replacement.headers.get('x-authowl-session-proof')!).ath)
      .toBe(await expectedHash(TOKEN));
    expect(proofClaims(replacement.headers.get('x-authowl-session-binding-proof')!).ath)
      .toBe(await expectedHash(nonce));
    expect(replacement.headers.get('x-authowl-session-proof'))
      .not.toBe(replacement.headers.get('x-authowl-session-binding-proof'));
  });

  it('uses a mint proof after abandoning a session whose proof key was lost', async () => {
    const projectId = freshProject();
    const engine = transportEngine(false);
    const config = configFor(projectId, engine.fetch);
    const mintUrl = `${config.projectBaseURL}/sign-in/email`;
    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });

    clearSessionProofKeyMemoryForTests();
    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });

    const replacement = engine.calls
      .filter((call) => call.url.pathname.endsWith('/sign-in/email'))[1]!;
    const nonce = replacement.headers.get('x-authowl-session-binding')!;
    expect(replacement.headers.has('authorization')).toBe(false);
    expect(replacement.headers.has('x-authowl-session-binding-proof')).toBe(false);
    expect(proofClaims(replacement.headers.get('x-authowl-session-proof')!).ath)
      .toBe(await expectedHash(nonce));
    expect(engine.calls.filter((call) => call.url.pathname.endsWith('/session/abandon')))
      .toHaveLength(1);
  });

  it('does not sign out the current session when reauthentication credentials are wrong', async () => {
    const projectId = freshProject();
    let mintCount = 0;
    const calls: RecordedCall[] = [];
    const provided = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({ url, method, headers });
      if (url.pathname.endsWith('/session/cookie-capability')) {
        return method === 'POST'
          ? new Response(null, { status: 204 })
          : Response.json({ cookieSupported: false });
      }
      if (url.pathname.endsWith('/sign-in/email')) {
        mintCount += 1;
        return mintCount === 1
          ? Response.json({ ok: true }, { headers: { 'set-auth-token': TOKEN } })
          : Response.json({ code: 'INVALID_CREDENTIALS' }, { status: 401 });
      }
      return Response.json({ ok: true });
    }) as typeof fetch;
    const config = configFor(projectId, provided);
    const mintUrl = `${config.projectBaseURL}/sign-in/email`;
    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });
    await config.session.prepareSession({ remember: true });
    await config.fetch(mintUrl, { method: 'POST' });
    await config.fetch(`${config.projectBaseURL}/get-session`);

    const read = calls.find((call) => call.url.pathname.endsWith('/get-session'))!;
    expect(read.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(calls.some((call) => call.url.pathname.endsWith('/session/abandon'))).toBe(false);
  });

  it('abandons exactly the paired token when the browser key is lost', async () => {
    const projectId = freshProject();
    const engine = transportEngine(false);
    const config = configFor(projectId, engine.fetch);
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, { method: 'POST' });

    clearSessionProofKeyMemoryForTests();
    await config.fetch(`${config.projectBaseURL}/get-session`);

    const abandonment = engine.calls.find((call) => call.url.pathname.endsWith('/session/abandon'))!;
    expect(abandonment.method).toBe('POST');
    expect(abandonment.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(abandonment.headers.get('x-authowl-session-transport')).toBe('bearer');
    expect(abandonment.headers.has('x-authowl-session-proof')).toBe(false);
    const read = engine.calls.find((call) => call.url.pathname.endsWith('/get-session'))!;
    expect(read.headers.has('authorization')).toBe(false);
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
    expect(sessionStorage.getItem(sessionBindingStorageKey(projectId))).toBeNull();
  });

  it('shares one origin key across clients and tabs', async () => {
    const first = await sessionProofKey(window.location.origin);
    const second = await sessionProofKey(window.location.origin);
    expect(second).toBe(first);
    expect(second.thumbprint).toBe(first.thumbprint);
    expect(first.privateKey.extractable).toBe(false);
    expect(first.persistent).toBe(false);
  });
});

/**
 * AO-436. A browser bound on the bearer transport comes to keep cookies (Safari
 * gaining CHIPS) and signs in again while it still holds its bound token. The
 * probe now says cookies work, so the new session lives in the jar, and nothing
 * on the cookie transport ever sends a proof. So the request that mints it must
 * not present the old session, the old one is revoked once it is replaced, and a
 * cookie the server refuses for want of a proof is cleared rather than kept.
 */
describe('a bound bearer browser that comes to keep cookies (AO-436)', () => {
  const NEXT_TOKEN = 'next-session.signature';
  type Call = RecordedCall & { credentials: RequestCredentials | undefined };
  type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
  const ticketCookie = (projectId: string) => `p_${projectId.replace(/-/g, '')}.two_factor`;
  const user = {
    id: 'user',
    email: 'someone@example.test',
    emailVerified: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  /**
   * A server whose cookie answer can change mid-test. Before the flip it mints
   * `TOKEN` for a declared sign-in; after it, `NEXT_TOKEN`. `answers` overrides
   * any path, by the end of its pathname.
   */
  function changingBrowser() {
    const calls: Call[] = [];
    const state = { cookies: false, answers: new Map<string, Answer>() };
    const engineFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({ url, method, headers, credentials: init?.credentials });
      if (url.pathname.endsWith('/session/cookie-capability')) {
        if (method === 'POST') return new Response(null, { status: 204 });
        return Response.json({ cookieSupported: state.cookies });
      }
      if (url.pathname.endsWith('/session/abandon')) return new Response(null, { status: 204 });
      for (const [path, answer] of state.answers) {
        if (url.pathname.endsWith(path)) {
          return Response.json(answer.body ?? { ok: true }, { status: answer.status ?? 200, headers: answer.headers });
        }
      }
      const declared = headers.get('x-authowl-session-transport') === 'bearer';
      if (/\/(sign-in\/[a-z-]+|sign-up\/email|phone-otp\/(verify|complete)|two-factor\/verify-totp)$/.test(url.pathname)) {
        return Response.json(
          { redirect: false, user, token: 'ignored', status: true, sessionCreated: true },
          { headers: declared ? { 'set-auth-token': state.cookies ? NEXT_TOKEN : TOKEN } : undefined },
        );
      }
      if (url.pathname.endsWith('/get-session')) return Response.json(null);
      return Response.json({ ok: true });
    }) as typeof fetch;
    return { calls, state, fetch: engineFetch };
  }

  /** Signed in on the bearer transport with a bound token, then the browser starts keeping cookies. */
  async function boundThenCookies() {
    const projectId = freshProject();
    const engine = changingBrowser();
    const config = configFor(projectId, engine.fetch);
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
    engine.state.cookies = true;
    engine.calls.length = 0;
    return { projectId, engine, config };
  }

  const callsTo = (calls: Call[], path: string) => calls.filter((call) => call.url.pathname.endsWith(path));
  const presentsSession = (call: Call) =>
    call.headers.has('authorization') || call.headers.has('x-authowl-session-proof');

  it('mints the cookie session without presenting the bound token or its proof', async () => {
    const { engine, config } = await boundThenCookies();
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));

    const [mint] = callsTo(engine.calls, '/sign-in/email');
    expect(presentsSession(mint!)).toBe(false);
    expect(mint!.headers.has('x-authowl-session-binding')).toBe(false);
    expect(mint!.headers.has('x-authowl-session-binding-proof')).toBe(false);
    // Still declared, so the answer says whether a session was minted.
    expect(mint!.headers.get('x-authowl-session-transport')).toBe('bearer');
  });

  it('revokes the replaced token once the cookie session lands, without touching the jar', async () => {
    const { projectId, engine, config } = await boundThenCookies();
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));

    const abandoned = callsTo(engine.calls, '/session/abandon');
    expect(abandoned).toHaveLength(1);
    expect(abandoned[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    // The answer clears session cookies, and the jar now holds the new one.
    expect(abandoned[0]!.credentials).toBe('omit');
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
    expect(localStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
    expect(sessionTokenStore(projectId).hasToken()).toBe(false);

    await config.fetch(`${config.projectBaseURL}/get-session`);
    const [read] = callsTo(engine.calls, '/get-session');
    expect(presentsSession(read!)).toBe(false);
    expect(read!.headers.has('x-authowl-session-transport')).toBe(false);
  });

  it('settles on a second-factor challenge, so the verify rides the jar and not the old session', async () => {
    const { projectId, engine, config } = await boundThenCookies();
    engine.state.answers.set('/sign-in/email', {
      body: { twoFactorRedirect: true },
      headers: { 'set-auth-challenge': `${ticketCookie(projectId)}=ticket.value` },
    });
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));
    // The verify continues that sign-in rather than beginning one.
    await config.fetch(`${config.projectBaseURL}/two-factor/verify-totp`, { method: 'POST' });

    const [verify] = callsTo(engine.calls, '/two-factor/verify-totp');
    expect(presentsSession(verify!)).toBe(false);
    expect(verify!.headers.has('x-authowl-session-transport')).toBe(false);
    expect(callsTo(engine.calls, '/session/abandon').map((call) => call.headers.get('authorization')))
      .toEqual([`Bearer ${TOKEN}`]);
  });

  it('keeps the bound session when the sign-in fails, and proves it again after', async () => {
    const { projectId, engine, config } = await boundThenCookies();
    engine.state.answers.set('/sign-in/email', { status: 401, body: { code: 'INVALID_EMAIL_OR_PASSWORD' } });
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));
    await config.fetch(`${config.projectBaseURL}/get-session`);

    expect(callsTo(engine.calls, '/session/abandon')).toEqual([]);
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
    const [read] = callsTo(engine.calls, '/get-session');
    expect(read!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(read!.headers.has('x-authowl-session-proof')).toBe(true);
  });

  it('ends the attempt on the answer to the door that began it, so a later token cannot settle it', async () => {
    // A sign-in answered without a session ends the attempt. A token on some
    // later answer, a refresh, is not the cookie session it was waiting for.
    const { projectId, engine, config } = await boundThenCookies();
    engine.state.answers.set('/sign-in/email', { status: 403, body: { code: 'EMAIL_NOT_VERIFIED' } });
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));
    engine.state.answers.set('/get-session', { body: null, headers: { 'set-auth-token': TOKEN } });
    await config.fetch(`${config.projectBaseURL}/get-session`);
    engine.state.answers.delete('/get-session');
    await config.fetch(`${config.projectBaseURL}/get-session`);

    expect(callsTo(engine.calls, '/session/abandon')).toEqual([]);
    expect(sessionTokenStore(projectId).hasToken()).toBe(true);
    const reads = callsTo(engine.calls, '/get-session');
    expect(reads.at(-1)!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it.each(['/get-session', '/sign-out'])(
    'clears a cookie the server refuses on %s, with no credential, and ends the session',
    async (path) => {
      const projectId = freshProject();
      const engine = changingBrowser();
      engine.state.cookies = true;
      const config = configFor(projectId, engine.fetch);
      // Cookie-only from the start: no token is held, the jar holds the session.
      await config.session.prepareSession({ remember: true });
      const ended = vi.fn();
      sessionTokenStore(projectId).subscribeLifecycle((event) => {
        if (event.type === 'endSession') ended();
      });
      engine.state.answers.set(path, { status: 401, body: { code: 'UNAUTHORIZED' } });

      await config.fetch(`${config.projectBaseURL}${path}`, { method: path === '/sign-out' ? 'POST' : 'GET' });

      const abandoned = callsTo(engine.calls, '/session/abandon');
      expect(abandoned).toHaveLength(1);
      expect(abandoned[0]!.credentials).toBe('include');
      expect(abandoned[0]!.headers.has('authorization')).toBe(false);
      expect(abandoned[0]!.headers.has('x-authowl-session-transport')).toBe(false);
      expect(ended).toHaveBeenCalledTimes(1);
    },
  );

  it('clears a refused cookie once per refused read, and never reads again by itself', async () => {
    // The clearing request cannot change the answer when the cookie is not the
    // one refused. Nothing may turn that into a loop: the store does not re-read
    // when a session ends, so each refusal costs exactly one clearing request.
    const projectId = freshProject();
    const engine = changingBrowser();
    engine.state.cookies = true;
    const config = configFor(projectId, engine.fetch);
    await config.session.prepareSession({ remember: true });
    engine.state.answers.set('/get-session', { status: 401, body: { code: 'UNAUTHORIZED' } });
    const client = createAuthOwlClient(config);

    await client.getSession();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(callsTo(engine.calls, '/session/abandon')).toHaveLength(1);
    expect(callsTo(engine.calls, '/get-session')).toHaveLength(1);

    await client.getSession();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(callsTo(engine.calls, '/session/abandon')).toHaveLength(2);
    expect(callsTo(engine.calls, '/get-session')).toHaveLength(2);
  });

  it.each([
    ['the server could not end the session', { status: 500, body: { error: 'internal error' } }],
    ['a 401 that says nothing about the session', { status: 401, body: { error: 'invalid publishable key' } }],
  ])('keeps the session after a failed sign-out (%s), so the user can try again', async (_label, answer) => {
    const { projectId, engine, config } = await boundOnBearer();
    const client = createAuthOwlClient(config);
    engine.state.answers.set('/sign-out', answer);

    expect((await client.signOut()).error?.status).toBe(answer.status);
    expect(sessionTokenStore(projectId).hasToken()).toBe(true);

    engine.state.answers.set('/sign-out', { status: 200, body: { success: true } });
    expect(await client.signOut()).toEqual({ data: { success: true }, error: null });
    expect(callsTo(engine.calls, '/sign-out').at(-1)!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(sessionTokenStore(projectId).hasToken()).toBe(false);
  });

  it.each([
    // The engine's own answer for no session.
    ['ended the session', null, false],
    ['refuses the session', { status: 401, body: { code: 'UNAUTHORIZED' } }, false],
    ['still has the session', { status: 200, body: { session: { id: 'session_1', userId: 'user_1', expiresAt: '2030-01-01T00:00:00.000Z' }, user } }, true],
    ['does not answer either', { status: 503, body: { error: 'down' } }, true],
  ])('asks the server once when a sign-out got no answer, and it %s', async (_label, read, kept) => {
    const { projectId, engine, config } = await boundOnBearer();
    const client = createAuthOwlClient({
      ...config,
      fetch: ((input, init) => String(input).endsWith('/sign-out')
        ? Promise.reject(new TypeError('network down'))
        : config.fetch(input, init)) as typeof config.fetch,
    });
    if (read) engine.state.answers.set('/get-session', read);
    engine.calls.length = 0;

    const result = await client.signOut();

    expect(result.error === null).toBe(!kept);
    expect(sessionTokenStore(projectId).hasToken()).toBe(kept);
    expect(callsTo(engine.calls, '/get-session')).toHaveLength(1);
  });

  it('counts a sign-out as done when the server refuses the session itself', async () => {
    const { projectId, engine, config } = await boundOnBearer();
    engine.state.answers.set('/sign-out', { status: 401, body: { code: 'UNAUTHORIZED', error: 'Unauthorized' } });

    expect(await createAuthOwlClient(config).signOut()).toEqual({ data: { success: true }, error: null });
    expect(sessionTokenStore(projectId).hasToken()).toBe(false);
  });

  // The perimeter answers this when its key check fails, before any session is read.
  const PERIMETER_REFUSAL = { error: 'invalid publishable key' };

  it.each(['/get-session', '/sign-out'])(
    'leaves a cookie session alone on a 401 on %s that is not the auth boundary\'s refusal',
    async (path) => {
      const projectId = freshProject();
      const engine = changingBrowser();
      engine.state.cookies = true;
      const config = configFor(projectId, engine.fetch);
      await config.session.prepareSession({ remember: true });
      const ended = vi.fn();
      sessionTokenStore(projectId).subscribeLifecycle((event) => {
        if (event.type === 'endSession') ended();
      });
      engine.state.answers.set(path, { status: 401, body: PERIMETER_REFUSAL });

      const response = await config.fetch(`${config.projectBaseURL}${path}`, {
        method: path === '/sign-out' ? 'POST' : 'GET',
      });

      expect(await response.json()).toEqual(PERIMETER_REFUSAL);
      expect(callsTo(engine.calls, '/session/abandon')).toEqual([]);
      expect(ended).not.toHaveBeenCalled();
    },
  );

  /** Signed in on the bearer transport with a bound token, cookies never kept. */
  async function boundOnBearer() {
    const projectId = freshProject();
    const engine = changingBrowser();
    const config = configFor(projectId, engine.fetch);
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, beginningSession({ method: 'POST' }));
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
    engine.calls.length = 0;
    return { projectId, engine, config };
  }

  it('keeps a bound bearer token on a 401 that is not the auth boundary\'s refusal', async () => {
    const { projectId, engine, config } = await boundOnBearer();
    engine.state.answers.set('/get-session', { status: 401, body: PERIMETER_REFUSAL });

    const response = await config.fetch(`${config.projectBaseURL}/get-session`);

    expect(await response.json()).toEqual(PERIMETER_REFUSAL);
    expect(callsTo(engine.calls, '/session/abandon')).toEqual([]);
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBe(TOKEN);
  });

  it('abandons a bound bearer token the auth boundary refuses, and leaves the answer readable', async () => {
    const { projectId, engine, config } = await boundOnBearer();
    engine.state.answers.set('/get-session', { status: 401, body: { code: 'UNAUTHORIZED', error: 'Unauthorized' } });

    const response = await config.fetch(`${config.projectBaseURL}/get-session`);

    expect(await response.json()).toEqual({ code: 'UNAUTHORIZED', error: 'Unauthorized' });
    const abandoned = callsTo(engine.calls, '/session/abandon');
    expect(abandoned.map((call) => call.headers.get('authorization'))).toEqual([`Bearer ${TOKEN}`]);
    expect(sessionStorage.getItem(sessionTokenStorageKey(projectId))).toBeNull();
  });

  it('leaves a cookie session alone on a refusal anywhere else', async () => {
    const projectId = freshProject();
    const engine = changingBrowser();
    engine.state.cookies = true;
    const config = configFor(projectId, engine.fetch);
    await config.session.prepareSession({ remember: true });
    engine.state.answers.set('/list-sessions', { status: 401, body: { code: 'UNAUTHORIZED' } });

    await config.fetch(`${config.projectBaseURL}/list-sessions`);

    expect(callsTo(engine.calls, '/session/abandon')).toEqual([]);
  });

  /** Every public door that begins a session, as a tenant calls it. */
  const beginningDoors: Array<{ path: string; run: (client: AuthOwlClient) => Promise<unknown> }> = [
    { path: '/sign-in/email', run: (client) => client.signIn.email({ email: 'a@b.test', password: 'pw' }) },
    { path: '/sign-in/username', run: (client) => client.signIn.username({ username: 'a', password: 'pw' }) },
    { path: '/sign-in/email-otp', run: (client) => client.signIn.emailOtp({ email: 'a@b.test', otp: '123456' }) },
    {
      path: '/sign-in/social',
      run: (client) => client.signIn.social({ provider: 'google', idToken: { token: 'id-token' } }),
    },
    { path: '/sign-up/email', run: (client) => client.signUp.email({ email: 'a@b.test', password: 'pw', name: 'A' }) },
    { path: '/phone-otp/verify', run: (client) => client.phoneOtp.verify({ phoneNumber: '+201000000000', code: '424242' }) },
    {
      path: '/phone-otp/complete',
      run: (client) => client.phoneOtp.complete({ phoneNumber: '+201000000000', attemptId: 'attempt', attemptToken: 'token' }),
    },
  ];

  it.each(beginningDoors)('$path does not present the bound session once cookies work', async ({ path, run }) => {
    const { engine, config } = await boundThenCookies();
    await run(createAuthOwlClient(config)).catch(() => undefined);

    const [call] = callsTo(engine.calls, path);
    expect(call, `no request reached ${path}`).toBeDefined();
    expect(presentsSession(call!)).toBe(false);
  });

  it('presents the bound session on the email verify by code, which the server runs on that session', async () => {
    // It mints nothing, and the server checks the session it presents there,
    // so withholding the token would leave the jar's copy of it to ride alone,
    // with no proof, and be refused on every try.
    const { engine, config } = await boundThenCookies();
    await createAuthOwlClient(config).emailOtp.verifyEmail({ email: 'a@b.test', otp: '123456' }).catch(() => undefined);

    const [verify] = callsTo(engine.calls, '/email-otp/verify-email');
    expect(verify, 'no request reached /email-otp/verify-email').toBeDefined();
    expect(verify!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(verify!.headers.has('x-authowl-session-proof')).toBe(true);
  });

  it.each<{ path: string; run: (client: AuthOwlClient) => Promise<unknown> }>([
    { path: '/email-change/current-code', run: ({ account }) => account.sendCurrentEmailCode() },
    { path: '/email-otp/request-email-change', run: ({ account }) => account.requestEmailChange({ newEmail: 'a@b.test' }) },
    { path: '/email-otp/change-email', run: ({ account }) => account.confirmEmailChange({ newEmail: 'a@b.test', otp: '123456' }) },
  ])('$path runs on the bound session, with its proof', async ({ path, run }) => {
    const { engine, config } = await boundThenCookies();
    await run(createAuthOwlClient(config));

    const [call] = callsTo(engine.calls, path);
    expect(call!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(call!.headers.has('x-authowl-session-proof')).toBe(true);
  });

  it('keeps presenting the bound session on a request that does not begin one', async () => {
    const { engine, config } = await boundThenCookies();
    await config.session.prepareSession({ remember: true });
    // A read that goes out while the sign-in is in flight still reads the session it holds.
    await config.fetch(`${config.projectBaseURL}/get-session`);

    const [read] = callsTo(engine.calls, '/get-session');
    expect(read!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(read!.headers.has('x-authowl-session-proof')).toBe(true);
  });
});

describe('a device whose clock is wrong (AO-426)', () => {
  const SERVER_NOW = Date.parse('2026-12-25T12:00:00Z');
  const device = vi.spyOn(Date, 'now');
  afterAll(() => device.mockRestore());

  /** A server that checks a proof's time as ours does, and says what time it is. */
  function clockedEngine(refusal = { code: 'UNAUTHORIZED' }) {
    const answers: { path: string; status: number }[] = [];
    const server = { ended: false };
    const engineFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname.split('/auth').at(-1)!;
      const proof = new Headers(init?.headers).get('x-authowl-session-proof');
      const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        answers.push({ path, status });
        return new Response(body === null ? null : JSON.stringify(body), {
          status, headers: { date: new Date(SERVER_NOW).toUTCString(), ...headers },
        });
      };
      if (path === '/session/cookie-capability') {
        return init?.method === 'POST' ? answer(204, null) : answer(200, { cookieSupported: false });
      }
      if (path === '/session/abandon') return answer(204, null);
      const age = proof ? SERVER_NOW / 1_000 - (proofClaims(proof).iat as number) : NaN;
      if (server.ended || !(age <= 30 && age >= -5)) return answer(401, refusal);
      return answer(200, { ok: true }, path === '/sign-in/email' ? { 'set-auth-token': TOKEN } : {});
    }) as typeof fetch;
    return { answers, server, fetch: engineFetch };
  }
  const paths = (engine: ReturnType<typeof clockedEngine>) =>
    engine.answers.filter(({ path }) => !path.startsWith('/session/')).map(({ path, status }) => `${path} ${status}`);

  async function signedIn(engine: ReturnType<typeof clockedEngine>) {
    const config = configFor(freshProject(), engine.fetch);
    await config.session.prepareSession({ remember: true });
    await config.fetch(`${config.projectBaseURL}/sign-in/email`, { method: 'POST', body: '{}' });
    return config;
  }

  it.each([
    ['ten minutes fast', 600_000],
    ['ten minutes slow', -600_000],
    ['six seconds fast', 6_000],
    ['right', 0],
  ])('signs in and stays signed in: %s', async (_name, skew) => {
    device.mockReturnValue(SERVER_NOW + skew);
    const engine = clockedEngine();
    const config = await signedIn(engine);
    await config.fetch(`${config.projectBaseURL}/get-session`);
    expect(paths(engine)).toEqual(['/sign-in/email 200', '/get-session 200']);
  });

  it.each([['fast', 600_000], ['slow', -600_000]])('keeps the session on the first request after a reload: %s', async (_name, skew) => {
    device.mockReturnValue(SERVER_NOW);
    const engine = clockedEngine();
    const config = await signedIn(engine);
    device.mockReturnValue(SERVER_NOW + skew);
    // Two at once: the second refusal finds the clock already moved.
    const answers = await Promise.all([1, 2].map(() => config.fetch(`${config.projectBaseURL}/get-session`)));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(paths(engine).slice(1).sort()).toEqual([200, 200, 401, 401].map((status) => `/get-session ${status}`));
    expect(engine.answers.some(({ path }) => path === '/session/abandon')).toBe(false);
  });

  it('never repeats a request that can change something, but learns the time from it', async () => {
    device.mockReturnValue(SERVER_NOW);
    const engine = clockedEngine();
    const config = await signedIn(engine);
    device.mockReturnValue(SERVER_NOW + 600_000);
    const create = () => config.fetch(`${config.projectBaseURL}/organization/create`, { method: 'POST', body: '{}' });
    expect((await create()).status).toBe(401);
    expect((await create()).status).toBe(200);
    expect(paths(engine).slice(1)).toEqual(['/organization/create 401', '/organization/create 200']);
  });

  it('sends a refused request once when the clocks agree, and ends the session', async () => {
    device.mockReturnValue(SERVER_NOW);
    const engine = clockedEngine();
    const config = await signedIn(engine);
    engine.server.ended = true;
    await config.fetch(`${config.projectBaseURL}/get-session`);
    expect(paths(engine).slice(1)).toEqual(['/get-session 401']);
    expect(engine.answers.some(({ path }) => path === '/session/abandon')).toBe(true);
  });

  it('does not repeat a request whose 401 is not about the session', async () => {
    device.mockReturnValue(SERVER_NOW);
    const engine = clockedEngine({ code: 'INVALID_KEY' });
    const config = await signedIn(engine);
    device.mockReturnValue(SERVER_NOW + 600_000);
    await config.fetch(`${config.projectBaseURL}/get-session`);
    expect(paths(engine).slice(1)).toEqual(['/get-session 401']);
  });
});
