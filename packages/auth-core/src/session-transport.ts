/**
 * The session, attached to a request and harvested off a response, in ONE place.
 *
 * BOTH CARGOES, NO SECOND WIRE. The sign-in challenge - the `two_factor` ticket
 * and the `dont_remember` flag - travels on this same transport, and it needed
 * not one line here: `declareOn` and `observe` below each carry both, so a
 * request that gets the session gets the challenge by construction. That is
 * deliberate rather than incidental. Wiring the challenge at the call sites that
 * know about 2FA is precisely the bug class this file exists to make
 * unrepresentable - a door that gets one cargo and not the other - and the
 * server's own ingress is built the same way for the same reason
 * (`bearerTransportHeaders` does both translations in one function, and the
 * headers it returns are obtainable nowhere else, so no door can opt into the
 * session half and forget the challenge half). See `session-challenge.ts`.
 *
 * WHY THIS IS A `fetch` DECORATOR AND NOT A STEP IN A CLIENT
 *
 * Because this SDK used to reach the network through two independent doors and
 * the first version of this transport wired one and missed the other. See
 * `TransportFetch` in `transport.ts`, which owns that incident and the guard it
 * produced.
 *
 * The doors have since been collapsed into one (`requestPublishableJson`), but
 * the session does not ride THAT, because a door is a thing somebody can add.
 * It rides the `fetch`, which no door can make a request without, and the brand
 * on `TransportFetch` makes an undecorated one refuse to typecheck at the one
 * boundary every request passes through. A deliberate opt-out still compiles and
 * is meant to; what the brand removes is the SILENT version, where a client
 * somebody added simply never carries the session and nothing anywhere says so.
 *
 * `resolveConfig` is the single producer: `config.fetch` is ALWAYS the decorated
 * fetch, wrapped around the host's if one was supplied. There is no undecorated
 * fetch left on a resolved config to reach for by mistake.
 */
import { sessionTokenStore, type SessionTokenStore } from './session-token';
import type { SessionStart } from './session-token';
import { issuesTwoFactorChallenge } from './session-challenge';
import { beginsSession } from './session-request';
import type { SessionProofKey } from './session-proof-client';
import type { TransportFetch } from './transport';
import {
  sessionTransportIntegration,
  type SessionTransportIntegration,
} from './session-integration';

const SESSION_PROOF_HEADER = 'x-authowl-session-proof';
const SESSION_BINDING_HEADER = 'x-authowl-session-binding';
const SESSION_BINDING_PROOF_HEADER = 'x-authowl-session-binding-proof';
const proofClient = () => import('./session-proof-client');

/**
 * Everything about this project's session that is NOT the ordinary fetch.
 *
 * Handed to the session controller directly rather than looked up from a project
 * id. The controller used to take that id and use it as BOTH the token store's
 * key and a BroadcastChannel name, which is only correct while the two strings
 * are the same string: pass a channel name and the controller silently measures
 * a private, permanently empty store. Two facts, two parameters.
 */
export type SessionBinding = {
  /**
   * The same transport with the session deliberately DETACHED - no token, no
   * challenge, no declaration, cookies only.
   *
   * Exactly one caller: the probe that measures whether this browser keeps our
   * cross-site cookie. Every other request attaches the token when we hold one,
   * which would make a session read succeed whether or not the cookie survived,
   * and the SDK would never learn the difference.
   */
  readonly probe: TransportFetch;
  /** The store the fetch above attaches from, and the lifecycle the doors drive. */
  readonly tokens: SessionTokenStore;
  /** Framework adapter registered on the caller-supplied fetch, when present. */
  readonly integration?: SessionTransportIntegration | null;
  /** Decide cookie-only or sender-bound bearer transport before a session mint. */
  prepareSession(start: SessionStart): Promise<void>;
};

export type SessionTransport = SessionBinding & {
  /** THE fetch for this project. */
  readonly fetch: TransportFetch;
};

/**
 * The headers this request will be sent with, starting from whatever the caller
 * already set.
 *
 * Always a COPY. `config.fetch` is public API (`ResolvedAuthConfig`), so a host
 * may hand it a long-lived `Headers` or a `Request` and reuse it; writing the
 * declaration into that object would leave the caller holding a token they never
 * asked for, and replay it after a sign-out has cleared ours.
 */
function inheritedHeaders(input: RequestInfo | URL, init: RequestInit | undefined): Headers {
  if (init?.headers) return new Headers(init.headers);
  if (typeof input === 'object' && input !== null && 'headers' in input) {
    return new Headers((input as Request).headers);
  }
  return new Headers();
}

/**
 * The auth boundary refused the session this request presented: its own 401,
 * whose body names `UNAUTHORIZED`. Any other 401 says nothing about the session
 * (the perimeter's `invalid publishable key` when its key check fails, for one).
 *
 * Read from a clone, so the caller still gets the response unread.
 */
async function isSessionRefusal(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  try {
    const body: unknown = await response.clone().json();
    return typeof body === 'object' && body !== null
      && (body as { code?: unknown }).code === 'UNAUTHORIZED';
  } catch {
    return false;
  }
}

/** A refusal of a session read or a sign-out, the two whose refusal means the session is over here. */
async function refusesSession(response: Response, url: string): Promise<boolean> {
  return /\/(get-session|sign-out)$/.test(new URL(url).pathname) && isSessionRefusal(response);
}

/**
 * Build the fetch every project request in this SDK goes through, plus the two
 * things that only the session controller needs.
 *
 * `provided` is the host's own fetch - React Native's cookie jar, a test double.
 * It is resolved at CALL time, not here, so a runtime whose global `fetch`
 * arrives after configuration still works.
 */
export function createSessionTransport(
  target: {
    projectId: string;
    projectBaseURL: string;
    publishableKey: string;
  },
  provided?: typeof fetch,
): SessionTransport {
  const tokens = sessionTokenStore(target.projectId);
  const base = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    (provided ?? globalThis.fetch)(input, init);
  const clientOrigin = typeof globalThis.location === 'object'
    && typeof globalThis.location.origin === 'string'
    && globalThis.location.origin !== 'null'
    ? globalThis.location.origin
    : null;
  let pendingBinding: { key: SessionProofKey; nonce: string } | null = null;
  let pendingCookieOnly = false;

  const projectHeaders = (): Headers => new Headers({
    'x-publishable-key': target.publishableKey,
  });

  /** `abandonSession`: revoke what `authorization` names, and clear the jar `credentials` carries. */
  async function abandon(
    authorization: string | null,
    credentials: RequestCredentials = 'include',
  ): Promise<void> {
    await proofClient().then((proof) => proof.abandonSession(
      base,
      `${target.projectBaseURL}/session/abandon`,
      projectHeaders(),
      authorization,
      credentials,
    ));
  }

  /**
   * The server refused the session this request presented, on the two requests
   * whose refusal means the session is over here: a read and a sign-out.
   *
   * On the bearer the token is revoked. On the cookie transport nothing is held
   * to revoke, and the refused session is a cookie in the jar that no script can
   * reach - one bound to a key nothing here can prove, which the server answers
   * 401 on every call for as long as it lives (AO-436). The same request, with
   * no credential, is the one thing that clears it.
   */
  async function endRefusedSession(authorization: string | null): Promise<void> {
    await abandon(authorization);
    tokens.endSession();
    pendingBinding = null;
    pendingCookieOnly = false;
  }

  async function prepareSession(start: SessionStart): Promise<void> {
    pendingBinding = null;
    pendingCookieOnly = false;
    const prepared = await proofClient().then((proof) => proof.prepareSenderConstrainedSession({
      tokens,
      start,
      clientOrigin,
      fetcher: base,
      projectBaseURL: target.projectBaseURL,
      headers: projectHeaders(),
    }));
    pendingBinding = prepared.binding;
    pendingCookieOnly = prepared.cookieOnly;
  }

  // Branded straight off `base`: "session detached" IS the undecorated fetch.
  const probe = base as TransportFetch;

  const withSession = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    // `credentials: 'omit'` is the caller stating this request carries no
    // credential at all - public config, the waitlist. The token and the cookie
    // are two spellings of the same session, so they have to be withheld
    // together; attaching one to a request that deliberately drops the other
    // would make the two transports mean different things, which is the single
    // invariant this whole feature rests on.
    if (init?.credentials === 'omit') return base(input, init);
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    // Cookies proven to work here: `declareOn` would add nothing and no response
    // can carry either cargo back, so skip copying headers this branch cannot
    // change. That is the steady state for every Chrome and Firefox user, on
    // every request they ever make - until the next sign-in re-arms the
    // measurement. The challenge needs no exception: this browser keeps the
    // ticket in its jar, where it is HttpOnly and strictly safer than a header.
    if (!tokens.wantsToken()) {
      const response = await base(input, init);
      if (await refusesSession(response, url)) await endRefusedSession(null);
      return response;
    }

    const beginning = beginsSession(init);
    const headers = inheritedHeaders(input, init);
    const declared = tokens.declareOn(headers);
    // A cookie-only attempt (AO-436): this browser now keeps our cookie, so the
    // session the door began will live in the jar, where no request ever carries
    // a proof. The request that mints it must therefore not present the bound
    // token it still holds: a server that saw that session proven would bind
    // the new one to its key, and the jar would hold a session nothing here can
    // prove. Still declared, so its answer says whether a session came of it.
    // The token itself is kept until that answer, which is when it is retired.
    const superseded = declared && beginning && pendingCookieOnly
      ? headers.get('authorization')
      : null;
    if (superseded) headers.delete('authorization');
    const authorization = headers.get('authorization');
    const method = (init?.method
      ?? (typeof input === 'object' && input !== null && 'method' in input
        ? (input as Request).method
        : 'GET')).toUpperCase();
    let proveAgain: (() => Promise<void>) | null = null;
    let signedClock = 0;
    if (declared && clientOrigin) {
      let carriesAuthorization = Boolean(authorization);
      if (authorization) {
        const token = authorization.replace(/^Bearer\s+/i, '');
        const expected = tokens.bindingThumbprint();
        if (expected) {
          const prove = async (): Promise<void> => {
            const proof = await proofClient();
            signedClock = proof.serverClock();
            headers.set(SESSION_PROOF_HEADER, await proof.createStoredSessionProof({
              origin: clientOrigin,
              expectedThumbprint: expected,
              method,
              url,
              token,
            }));
          };
          try {
            await prove();
            if (!pendingBinding) proveAgain = prove;
          } catch {
            await abandon(authorization);
            tokens.endSession();
            headers.delete('authorization');
            headers.delete(SESSION_PROOF_HEADER);
            headers.delete(SESSION_BINDING_HEADER);
            headers.delete(SESSION_BINDING_PROOF_HEADER);
            carriesAuthorization = false;
          }
        }
      }
      if (pendingBinding) {
        const binding = pendingBinding;
        headers.set(SESSION_BINDING_HEADER, binding.nonce);
        headers.set(
          carriesAuthorization ? SESSION_BINDING_PROOF_HEADER : SESSION_PROOF_HEADER,
          await proofClient().then(
            (proof) => proof.createSessionProof({
              key: binding.key,
              method,
              url,
              token: binding.nonce,
            }),
          ),
        );
      }
    }
    let response = await base(input, { ...init, headers });
    // A device clock that is wrong has every proof refused, and the first request
    // of a page signs before the server's clock is known. The refusal tells it, or
    // told another request since this one was signed. Only a GET is sent once
    // more: an answer like this can also follow a request that did its work.
    if (
      proveAgain
      && await isSessionRefusal(response)
      && (await proofClient()).serverClock(response) !== signedClock
      && method === 'GET'
    ) {
      await proveAgain();
      response = await base(input, { ...init, headers });
    }
    // Only a declared request can be answered with a token or a challenge, and
    // only a declared request should be trusted to hand us either.
    if (declared) {
      if (await refusesSession(response, url)) {
        await endRefusedSession(headers.get('authorization'));
      } else {
        tokens.observe(response.headers);
        // Only the answer to the request the door began settles a cookie-only
        // attempt, and any answer to it does. A token on some later answer -
        // a refresh of the session still held - is not the cookie session the
        // attempt was waiting for, and settling on it would drop that session's
        // only credential. A second-factor ticket settles it too: the engine
        // deleted the session it would have minted, and the verify that follows
        // must ride the jar, since a verify presenting the old session is
        // answered ON it and mints nothing.
        if (beginning && pendingCookieOnly) {
          pendingCookieOnly = false;
          if (
            response.headers.has('set-auth-token')
            || issuesTwoFactorChallenge(response.headers)
          ) {
            tokens.completeCookieTransport();
            // Revoked, not just forgotten. `omit`, or the answer's cookie
            // deletions would clear the session that just replaced it.
            if (superseded) await abandon(superseded, 'omit');
          }
        }
        if (response.headers.has('set-auth-token')) pendingBinding = null;
      }
    }
    return response;
  };

  // The brand is minted here and nowhere else outside `withoutSessionTransport`,
  // in the module whose whole subject is what it means. See `TransportFetch`.
  return {
    fetch: withSession as TransportFetch,
    probe,
    tokens,
    integration: sessionTransportIntegration(provided),
    prepareSession,
  };
}
