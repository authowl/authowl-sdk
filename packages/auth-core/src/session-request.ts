export const AUTH_REQUEST_TIMEOUT_MS = 10_000;

/**
 * The deadline for a request that MINTS a session: a sign-in, a sign-in or
 * second-factor verify, a sign-up and the passkey verify (AO-316). Abandoning
 * one is not like abandoning a read: the server finishes anyway, so the session
 * it creates is orphaned and a single-use code is spent. The server sets no
 * overall bound: Postgres runs with no server-side statement timeout and the
 * app sets no request timeout. Its finite stages are a 5 s pool acquire and,
 * on the phone verify route, one provider call bounded at 8 s; with up to four
 * acquires that route's finite stages add up to about 28 s, which 10 s did not
 * cover and 30 s does. A starved host answered a phone verify in 12 s. Reads,
 * and the redirect exchange the first session read waits on, stay at
 * {@link AUTH_REQUEST_TIMEOUT_MS}.
 */
export const SESSION_MINT_TIMEOUT_MS = 30_000;

/** @internal Bound a complete session request, including response body reads. */
export async function withSessionRequestDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs = AUTH_REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('AuthOwl session transport request timed out.'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      request(controller.signal),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function boundedSessionFetch(
  fetcher: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = AUTH_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  return withSessionRequestDeadline(
    (signal) => fetcher(input, { ...init, signal }),
    timeoutMs,
  );
}

/**
 * Marks the one request a door that BEGAN a session sends to mint it (AO-436).
 *
 * The session transport needs to know which answer settles the beginning: when
 * this browser has come to keep cookies while it still holds a bound bearer, the
 * new session lives in the jar, so the request minting it must not present the
 * old token, and only ITS answer may retire that token. A path list cannot say
 * which request that is (`beginSession` in `native-client.ts` owns why), and a
 * header would put a private fact on the wire, so it rides the `RequestInit` as
 * a symbol. Object spreads keep it on the way down to the fetch decorator, and
 * `fetch` itself ignores it.
 */
const BEGINS_SESSION = Symbol('authowl.beginsSession');

/** @internal Mark `init` as the request that mints the session a door began. */
export function beginningSession<T extends RequestInit>(init: T): T {
  (init as Record<symbol, unknown>)[BEGINS_SESSION] = true;
  return init;
}

/** @internal Whether `init` is the request that mints the session a door began. */
export function beginsSession(init: RequestInit | undefined): boolean {
  return (init as Record<symbol, unknown> | undefined)?.[BEGINS_SESSION] === true;
}
