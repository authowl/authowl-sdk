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
