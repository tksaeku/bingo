import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { PASSKEY_REJECTED_MESSAGE, SESSION_ENDED_MESSAGE } from '../constants';
import { authApi } from '../services/api';
import { getAdminSessionSnapshot, setAdminSession, subscribeToAdminSession } from '../services/adminSessionStore';
import {
  announceAdminSessionChange,
  subscribeToAdminSessionChecks,
  verifyAdminSession,
} from '../services/adminSessionSync';
import { getErrorMessage, getErrorStatus, getIsUnauthorized } from '../services/apiErrors';
import { PasskeyAlreadyRegisteredError } from '../services/PasskeyAlreadyRegisteredError';
import { PasskeyDismissedError } from '../services/PasskeyDismissedError';
import {
  createPasskey,
  getSupportsPasskeys,
  unlockWithPasskey as runPasskeyUnlock,
} from '../services/passkeyCeremony';
import type { AdminSessionStatus } from '../types';

/** Shown when the submitted admin key is blank. */
const EMPTY_KEY_MESSAGE = 'Enter the admin key.';

/** Shown when the server rejects the admin key. */
const KEY_REJECTED_MESSAGE = 'That admin key was not accepted.';

interface UseAdminSessionResult {
  status: AdminSessionStatus;
  /** True while a sign-in, passkey, or lock request is in flight. */
  isBusy: boolean;
  /** The latest action error, or the reason the session ended; null when there is none. */
  error: string | null;
  /** True after a key sign-in on a passkey-capable browser, until the offer is added or dismissed. */
  justSignedInWithKey: boolean;
  /** Signs in with a passkey (needs a user gesture). */
  unlockWithPasskey: () => Promise<void>;
  /** Signs in with the admin key. Resolves true when accepted. */
  unlockWithKey: (candidateKey: string) => Promise<boolean>;
  /** Registers a passkey for this device. Resolves true when created. */
  addPasskey: (name?: string) => Promise<boolean>;
  dismissAddPasskeyOffer: () => void;
  /** Ends the session on the server and returns to the unlock screen. */
  lock: () => Promise<void>;
  /** Returns to the unlock screen after an admin request answered 401. */
  markSessionEnded: () => void;
}

/**
 * The shared admin session. The first mount while the status is `checking` asks the server whether
 * the session cookie is valid, and the server is asked again whenever the tab becomes visible, the
 * page is restored from the back/forward cache, or another tab signs in or locks. Every instance
 * reads the same store, so unlocking one page unlocks all; signing in or locking tells the other tabs.
 */
export function useAdminSession(): UseAdminSessionResult {
  const { status, message } = useSyncExternalStore(subscribeToAdminSession, getAdminSessionSnapshot);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [justSignedInWithKey, setJustSignedInWithKey] = useState(false);

  useEffect(() => {
    if (getAdminSessionSnapshot().status === 'checking') {
      void verifyAdminSession();
    }
    return subscribeToAdminSessionChecks(() => {
      void verifyAdminSession();
    });
  }, []);

  /** Runs one busy-guarded action; the action returns its result or throws. */
  const runAction = useCallback(
    async <Result>(
      action: () => Promise<Result>,
      fallback: Result,
      getFailureMessage: (error: unknown) => string,
    ): Promise<Result> => {
      setIsBusy(true);
      setActionError(null);
      try {
        return await action();
      } catch (error) {
        if (getIsUnauthorized(error) && getAdminSessionSnapshot().status === 'unlocked') {
          setAdminSession('locked', SESSION_ENDED_MESSAGE);
          return fallback;
        }
        setActionError(getFailureMessage(error));
        return fallback;
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const unlockWithPasskey = useCallback(async (): Promise<void> => {
    await runAction(
      async () => {
        await runPasskeyUnlock();
        setAdminSession('unlocked');
        announceAdminSessionChange();
      },
      undefined,
      (error) => {
        if (error instanceof PasskeyDismissedError) {
          return error.message;
        }
        return getErrorStatus(error) === 401
          ? PASSKEY_REJECTED_MESSAGE
          : getErrorMessage(error, 'Could not unlock with a passkey.');
      },
    );
  }, [runAction]);

  const unlockWithKey = useCallback(
    async (candidateKey: string): Promise<boolean> => {
      const trimmedKey = candidateKey.trim();
      if (trimmedKey === '') {
        setActionError(EMPTY_KEY_MESSAGE);
        return false;
      }
      return runAction(
        async () => {
          await authApi.signInWithKey(trimmedKey);
          setJustSignedInWithKey(getSupportsPasskeys());
          setAdminSession('unlocked');
          announceAdminSessionChange();
          return true;
        },
        false,
        (error) =>
          getErrorStatus(error) === 401
            ? KEY_REJECTED_MESSAGE
            : getErrorMessage(error, 'Could not verify the admin key.'),
      );
    },
    [runAction],
  );

  const addPasskey = useCallback(
    (name?: string): Promise<boolean> =>
      runAction(
        async () => {
          await createPasskey(name);
          setJustSignedInWithKey(false);
          return true;
        },
        false,
        (error) => {
          const isExpectedPasskeyError =
            error instanceof PasskeyDismissedError || error instanceof PasskeyAlreadyRegisteredError;
          return isExpectedPasskeyError ? error.message : getErrorMessage(error, 'Could not add the passkey.');
        },
      ),
    [runAction],
  );

  const dismissAddPasskeyOffer = useCallback((): void => {
    setJustSignedInWithKey(false);
  }, []);

  const lock = useCallback(async (): Promise<void> => {
    await runAction(
      async () => {
        await authApi.signOut();
        setJustSignedInWithKey(false);
        setAdminSession('locked');
        announceAdminSessionChange();
      },
      undefined,
      (error) => getErrorMessage(error, 'Could not lock the session.'),
    );
  }, [runAction]);

  const markSessionEnded = useCallback((): void => {
    setActionError(null);
    setJustSignedInWithKey(false);
    setAdminSession('locked', SESSION_ENDED_MESSAGE);
    announceAdminSessionChange();
  }, []);

  return {
    status,
    isBusy,
    error: actionError ?? message,
    justSignedInWithKey,
    unlockWithPasskey,
    unlockWithKey,
    addPasskey,
    dismissAddPasskeyOffer,
    lock,
    markSessionEnded,
  };
}
