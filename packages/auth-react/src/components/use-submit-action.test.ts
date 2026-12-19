// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// useSubmitAction pulls the localized server-error mapper from the i18n module;
// stub it to the fallback so the hook can run without provider context.
// The SIGN_IN_* outcomes core codes after a re-check come back as their code,
// so a test can tell them from the caller's fallback.
vi.mock('../i18n', () => ({
  useServerError: () => (error: { code?: string } | null, fallback: string) =>
    error?.code?.startsWith('SIGN_IN_') ? error.code : fallback,
  useT: () => (key: string) => key,
}));

import type { SignInCheck } from '@authowl/core';
import { useSubmitAction, type SignInRecoveryOptions } from './use-submit-action';

describe('useSubmitAction keepPendingOnSuccess', () => {
  it('keeps pending true after a successful action when the flag is set', async () => {
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: { ok: true }, error: null }), {
        failure: 'failed',
        keepPendingOnSuccess: true,
      });
    });
    // The redirect-out action succeeded; the spinner persists through navigation.
    expect(result.current.pending).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('resets pending after a successful action by default', async () => {
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: { ok: true }, error: null }), {
        failure: 'failed',
      });
    });
    expect(result.current.pending).toBe(false);
  });

  it('resets pending on an error result even with keepPendingOnSuccess', async () => {
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: { code: 'NOPE' } }), {
        failure: 'failed',
        keepPendingOnSuccess: true,
      });
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBe('failed');
  });

  it('resets pending when the action throws even with keepPendingOnSuccess', async () => {
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(
        async () => {
          throw new Error('boom');
        },
        { failure: 'failed', keepPendingOnSuccess: true },
      );
    });
    expect(result.current.pending).toBe(false);
    // A throw is never the server's answer, so it never shows `failure` (AO-316).
    expect(result.current.error).toBe('common.error.tryAgain');
  });
});

it('coalesces a completion and manual submit in the same pending window', async () => {
  const { result } = renderHook(() => useSubmitAction());
  let resolve!: (value: { data: null; error: null }) => void;
  const action = vi.fn(() => new Promise<{ data: null; error: null }>((settle) => { resolve = settle; }));
  await act(async () => {
    const first = result.current.run(action, { failure: 'failed' });
    await result.current.run(action, { failure: 'failed' });
    expect(action).toHaveBeenCalledTimes(1);
    resolve({ data: null, error: null });
    await first;
  });
  expect(result.current.pending).toBe(false);
});

it('commits opted-in success before awaiting the handoff and clears it on the next run', async () => {
  const { result } = renderHook(() => useSubmitAction());
  let finish!: () => void;
  const handoff = new Promise<void>((resolve) => { finish = resolve; });
  let running!: Promise<void>;
  await act(async () => {
    running = result.current.run(async () => ({ data: null, error: null }), {
      failure: 'failed', trackSuccess: true,
      onSuccess: () => {
        expect(result.current.succeeded).toBe(true);
        expect(result.current.pending).toBe(true);
        return handoff;
      },
    });
  });
  expect(result.current.succeeded).toBe(true);
  expect(result.current.pending).toBe(true);
  await act(async () => { finish(); await running; });
  expect(result.current.pending).toBe(false);
  await act(async () => {
    await result.current.run(async () => ({ data: null, error: null }), { failure: 'failed' });
  });
  expect(result.current.succeeded).toBe(false);
});

it.each(['throw', 'reject'] as const)('rolls back success when onSuccess %ss', async (failure) => {
  const { result } = renderHook(() => useSubmitAction());
  let succeededDuringHandoff: boolean | undefined;
  await act(async () => {
    await result.current.run(async () => ({ data: null, error: null }), {
      failure: 'handoff failed', trackSuccess: true,
      onSuccess: () => {
        succeededDuringHandoff = result.current.succeeded;
        if (failure === 'throw') throw new Error('handoff');
        return Promise.reject(new Error('handoff'));
      },
    });
  });
  expect(result.current.succeeded).toBe(false);
  expect(result.current.pending).toBe(false);
  expect(succeededDuringHandoff).toBe(true);
  expect(result.current.error).toBe('common.error.tryAgain');
});

it('resets success and pending only for a persisted pageshow', async () => {
  const { result } = renderHook(() => useSubmitAction());
  await act(async () => {
    await result.current.run(async () => ({ data: null, error: null }), {
      failure: 'failed', trackSuccess: true, keepPendingOnSuccess: true,
    });
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
  });
  expect(result.current.succeeded).toBe(true);
  expect(result.current.pending).toBe(true);
  act(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  expect(result.current.succeeded).toBe(false);
  expect(result.current.pending).toBe(false);
});

describe('useSubmitAction sign-in recovery (AO-316)', () => {
  const abandoned = { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' };
  const refused = { status: 400, code: 'INVALID_OTP', message: 'Invalid OTP' };
  const account = { email: 'mona@example.test' };
  function recoveryWith(...outcomes: SignInCheck[]) {
    const checkSignIn = vi.fn<SignInRecoveryOptions['client']['checkSignIn']>();
    for (const outcome of outcomes) checkSignIn.mockResolvedValueOnce(outcome);
    const snapshot: { data: unknown; error: unknown; isPending: boolean } = {
      data: null,
      error: null,
      isPending: false,
    };
    const client = {
      sessionStore: { getSnapshot: () => snapshot },
      checkSignIn,
    } as unknown as SignInRecoveryOptions['client'];
    return { checkSignIn, snapshot, recovery: { client, account, onSignedIn: vi.fn() } };
  }
  async function submit(
    result: { current: ReturnType<typeof useSubmitAction> },
    error: object,
    options: Partial<Parameters<ReturnType<typeof useSubmitAction>['run']>[1]>,
  ) {
    await act(async () => {
      await result.current.run(async () => ({ data: null, error }), { failure: 'refusal', ...options });
    });
  }

  it('asks the server about the account and finishes as signed in when it did sign that account in', async () => {
    const { checkSignIn, recovery } = recoveryWith('signed-in');
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { trackSuccess: true, onSuccess, recovery });
    expect(checkSignIn).toHaveBeenCalledWith(account);
    expect(recovery.onSignedIn).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(result.current.succeeded).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('says not signed in, never the refusal, when the server has no session', async () => {
    const { recovery } = recoveryWith('signed-out', 'signed-out');
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { recovery });
    expect(result.current.error).toBe('SIGN_IN_NOT_COMPLETED');
    expect(result.current.pending).toBe(false);
    expect(recovery.onSignedIn).not.toHaveBeenCalled();
    // A code form names the control that gets a new code.
    await submit(result, abandoned, { recovery: { ...recovery, notSignedIn: 'use a different email' } });
    expect(result.current.error).toBe('use a different email');
  });

  it('turns a refusal into the sign-in when an earlier unanswered attempt did sign the user in', async () => {
    const { checkSignIn, recovery } = recoveryWith('unknown', 'signed-in');
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { onSuccess, recovery });
    expect(result.current.error).toBe('SIGN_IN_UNCONFIRMED');
    // The abandoned attempt may have spent the code, so the retry's refusal is
    // not taken at its word until the session question is settled.
    await submit(result, refused, { trackSuccess: true, onSuccess, recovery });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
    expect(recovery.onSignedIn).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(result.current.succeeded).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('shows the refusal once the server confirms no session, then trusts the next one', async () => {
    const { checkSignIn, recovery } = recoveryWith('unknown', 'signed-out');
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { recovery });
    await submit(result, refused, { recovery });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBe('refusal');
    await submit(result, refused, { recovery });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
  });

  it('keeps a definite refusal, and the side effect it maps to, when the re-check gets no answer either', async () => {
    const { checkSignIn, recovery } = recoveryWith('unknown', 'unknown');
    const lockout = { status: 429, code: 'RATE_LIMITED', message: 'Try again in 15 minutes.' };
    const mapError = vi.fn((error: { code?: string }) => (error.code === lockout.code ? 'locked for 15 minutes' : null));
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { recovery, mapError });
    expect(result.current.error).toBe('SIGN_IN_UNCONFIRMED');
    await submit(result, lockout, { recovery, mapError });
    expect(checkSignIn).toHaveBeenCalledTimes(2);
    // The form sees the server's answer, not the unconfirmed code.
    expect(mapError).toHaveBeenLastCalledWith(lockout);
    expect(result.current.error).toBe('locked for 15 minutes');
    expect(recovery.onSignedIn).not.toHaveBeenCalled();
  });

  it('does not re-check an answered refusal, or anything without a recovery', async () => {
    const { checkSignIn, recovery } = recoveryWith();
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, refused, { recovery });
    await submit(result, abandoned, {});
    expect(checkSignIn).not.toHaveBeenCalled();
  });

  it.each([
    ['still pending', { data: null, error: null, isPending: true }],
    ['after a failed read', { data: null, error: { status: 0, code: 'FETCH_ERROR' }, isPending: false }],
    ['holding a session', { data: { session: { id: 'held-before' } }, error: null, isPending: false }],
  ])('does not re-check when the store at submit is %s', async (_state, state) => {
    const { checkSignIn, snapshot, recovery } = recoveryWith('signed-in');
    // A session found then may predate the attempt, so it says nothing about it.
    Object.assign(snapshot, state);
    const { result } = renderHook(() => useSubmitAction());
    await submit(result, abandoned, { recovery });
    expect(checkSignIn).not.toHaveBeenCalled();
    expect(recovery.onSignedIn).not.toHaveBeenCalled();
    expect(result.current.error).toBe('refusal');
  });

  it('shows generic copy, never the refusal, when the action throws', async () => {
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => { throw new Error('offline'); }, { failure: 'refusal' });
    });
    expect(result.current.error).toBe('common.error.tryAgain');
    expect(result.current.pending).toBe(false);
  });
});
