// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// useSubmitAction pulls the localized server-error mapper from the i18n module;
// stub it to the fallback so the hook can run without provider context.
vi.mock('../i18n', () => ({
  useServerError: () => (_error: unknown, fallback: string) => fallback,
  useT: () => (key: string) => key,
}));

import type { SignInRecovery } from '@authowl/core';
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
    expect(result.current.error).toBe('failed');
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
  expect(result.current.error).toBe('handoff failed');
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
  function recoveryWith(...outcomes: SignInRecovery[]) {
    const recoverSignIn = vi.fn<SignInRecoveryOptions['client']['recoverSignIn']>();
    for (const outcome of outcomes) recoverSignIn.mockResolvedValueOnce(outcome);
    const snapshot = { data: null as { session: { id: string } } | null };
    const client = {
      sessionStore: { getSnapshot: () => snapshot },
      recoverSignIn,
    } as unknown as SignInRecoveryOptions['client'];
    return { recoverSignIn, snapshot, recovery: { client, onSignedIn: vi.fn() } };
  }

  it('asks the server and finishes as signed in when it did sign the user in', async () => {
    const { recoverSignIn, recovery } = recoveryWith('signed-in');
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), {
        failure: 'refusal', trackSuccess: true, onSuccess, recovery,
      });
    });
    expect(recoverSignIn).toHaveBeenCalledWith({ previousSessionId: null });
    expect(recovery.onSignedIn).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(result.current.succeeded).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.unanswered).toBe(false);
  });

  it('says not signed in, never the refusal, when the server has no new session', async () => {
    const { recovery } = recoveryWith('signed-out');
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), {
        failure: 'refusal', recovery,
      });
    });
    expect(result.current.error).toBe('signIn.timeout.notSignedIn');
    expect(result.current.unanswered).toBe(true);
    expect(result.current.pending).toBe(false);
    expect(recovery.onSignedIn).not.toHaveBeenCalled();
  });

  it('re-checks a definite refusal that follows an unanswered re-check, then trusts the next one', async () => {
    const { recoverSignIn, recovery } = recoveryWith('unknown', 'signed-out');
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), {
        failure: 'refusal', recovery,
      });
    });
    expect(result.current.unanswered).toBe(true);
    // The abandoned attempt may have spent the code, so the retry's refusal is
    // not taken at its word until the session question is settled.
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: refused }), {
        failure: 'refusal', recovery,
      });
    });
    expect(recoverSignIn).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBe('refusal');
    expect(result.current.unanswered).toBe(false);
    // Settled: a further refusal is shown without asking again.
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: refused }), {
        failure: 'refusal', recovery,
      });
    });
    expect(recoverSignIn).toHaveBeenCalledTimes(2);
  });

  it('does not re-check an answered refusal, or anything without a recovery', async () => {
    const { recoverSignIn, recovery } = recoveryWith();
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: refused }), {
        failure: 'refusal', recovery,
      });
    });
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), { failure: 'refusal' });
    });
    expect(recoverSignIn).not.toHaveBeenCalled();
    expect(result.current.unanswered).toBe(false);
  });

  it('does not re-check on a page that held a session before the attempt', async () => {
    const { recoverSignIn, snapshot, recovery } = recoveryWith('signed-in');
    // Finding a session there would say nothing about this attempt.
    snapshot.data = { session: { id: 'held-before' } };
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), {
        failure: 'refusal', recovery,
      });
    });
    expect(recoverSignIn).not.toHaveBeenCalled();
    expect(recovery.onSignedIn).not.toHaveBeenCalled();
    expect(result.current.unanswered).toBe(false);
  });

  it('treats a re-check that throws as unanswered, not as a thrown action', async () => {
    const { recoverSignIn, recovery } = recoveryWith();
    recoverSignIn.mockRejectedValueOnce(new Error('projection failed'));
    const { result } = renderHook(() => useSubmitAction());
    await act(async () => {
      await result.current.run(async () => ({ data: null, error: abandoned }), {
        failure: 'refusal', recovery,
      });
    });
    // The catch-all for a thrown action would show `failure` without marking
    // the attempt unanswered; this one takes the mapped, unanswered path.
    expect(result.current.unanswered).toBe(true);
    expect(result.current.pending).toBe(false);
  });
});
