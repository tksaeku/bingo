import { SESSION_ENDED_MESSAGE } from '../constants';
import { adminApi } from './api';
import { getAdminSessionSnapshot, setAdminSession } from './adminSessionStore';
import { getIsUnauthorized } from './apiErrors';

/** Channel the open tabs use to tell each other the session changed. */
const ADMIN_SESSION_CHANNEL_NAME = 'bingo-admin-session';

/** The verification in flight, shared so overlapping triggers send one request. */
let inFlightVerification: Promise<void> | null = null;

/** This tab's channel, shared for sending and receiving so the tab never hears its own announcements. */
let channel: BroadcastChannel | null = null;

/** The tab's channel, created on first use; null when the browser cannot message its other tabs. */
function getChannel(): BroadcastChannel | null {
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(ADMIN_SESSION_CHANNEL_NAME);
  }
  return channel;
}

/**
 * Asks the server whether the session cookie is valid and applies the answer to the store.
 * A result is dropped when the store changed while the request was in flight (a sign-in or lock
 * finished first). A 401 locks; any other failure locks only the first check and otherwise keeps
 * the current state, so a flaky connection does not sign the admin out.
 */
async function runVerification(): Promise<void> {
  const startingSnapshot = getAdminSessionSnapshot();
  try {
    await adminApi.verify();
    if (getAdminSessionSnapshot() === startingSnapshot && startingSnapshot.status !== 'unlocked') {
      setAdminSession('unlocked');
    }
  } catch (error) {
    if (getAdminSessionSnapshot() !== startingSnapshot) {
      return;
    }
    if (startingSnapshot.status === 'checking') {
      setAdminSession('locked');
      return;
    }
    if (getIsUnauthorized(error) && startingSnapshot.status === 'unlocked') {
      setAdminSession('locked', SESSION_ENDED_MESSAGE);
    }
  }
}

/** Verifies the session with the server; calls made while one is in flight share it. */
export function verifyAdminSession(): Promise<void> {
  if (inFlightVerification === null) {
    inFlightVerification = runVerification().finally(() => {
      inFlightVerification = null;
    });
  }
  return inFlightVerification;
}

/** Tells the other open tabs that this tab signed in or out, so they verify again. */
export function announceAdminSessionChange(): void {
  getChannel()?.postMessage('changed');
}

/**
 * Calls `onCheckNeeded` whenever the session may have changed outside this tab: the tab becomes
 * visible again, the page is restored from the back/forward cache, or another tab announces a
 * change. Returns the unsubscribe function.
 */
export function subscribeToAdminSessionChecks(onCheckNeeded: () => void): () => void {
  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      onCheckNeeded();
    }
  };
  const handlePageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) {
      onCheckNeeded();
    }
  };
  const tabChannel = getChannel();

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pageshow', handlePageShow);
  tabChannel?.addEventListener('message', onCheckNeeded);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pageshow', handlePageShow);
    tabChannel?.removeEventListener('message', onCheckNeeded);
  };
}
