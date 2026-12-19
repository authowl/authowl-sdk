export class AuthOwlError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = 'AuthOwlError';
  }
}

/**
 * @deprecated The client never throws this: a rate-limited request resolves
 * with an error, like every failed request. Branch on `error.status === 429`;
 * `error.retryAfterSeconds` holds the wait when the server sent one. Still
 * exported, so existing imports keep compiling.
 */
export class RateLimitedError extends AuthOwlError {
  constructor(public readonly retryAfterSeconds: number, cause?: unknown) {
    super(`Rate limited. Retry after ${retryAfterSeconds}s.`, cause);
    this.name = 'RateLimitedError';
  }
}

/**
 * @deprecated The client never throws this. A publishable key that is missing,
 * malformed or secret throws a plain `Error` when the client is created, and a
 * key the server refuses resolves with an error, like every failed request.
 * Still exported, so existing imports keep compiling.
 */
export class InvalidKeyError extends AuthOwlError {
  constructor(message = 'invalid publishable key', cause?: unknown) {
    super(message, cause);
    this.name = 'InvalidKeyError';
  }
}
