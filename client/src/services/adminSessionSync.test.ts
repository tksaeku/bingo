import { waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SESSION_ENDED_MESSAGE } from '../constants';
import { createAxiosError } from '../test/axiosErrors';
import { adminApi } from './api';
import { getAdminSessionSnapshot, setAdminSession } from './adminSessionStore';
import { announceAdminSessionChange, subscribeToAdminSessionChecks, verifyAdminSession } from './adminSessionSync';

vi.mock('./api', () => ({
  adminApi: { verify: vi.fn() },
}));

/** Fires a `visibilitychange` event with the given visibility state. */
function setVisibility(visibilityState: DocumentVisibilityState): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibilityState);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('adminSessionSync', () => {
  describe('verifyAdminSession', () => {
    it('unlocks a locked session when the cookie is valid', async () => {
      setAdminSession('locked');
      vi.mocked(adminApi.verify).mockResolvedValue(undefined);

      await verifyAdminSession();

      expect(getAdminSessionSnapshot()).toEqual({ status: 'unlocked', message: null });
    });

    it('locks an unlocked session with the session-ended message on a 401', async () => {
      setAdminSession('unlocked');
      vi.mocked(adminApi.verify).mockRejectedValue(createAxiosError(401, 'Unauthorized'));

      await verifyAdminSession();

      expect(getAdminSessionSnapshot()).toEqual({ status: 'locked', message: SESSION_ENDED_MESSAGE });
    });

    it('locks the first check on any failure', async () => {
      vi.mocked(adminApi.verify).mockRejectedValue(createAxiosError(500, 'Boom'));

      await verifyAdminSession();

      expect(getAdminSessionSnapshot()).toEqual({ status: 'locked', message: null });
    });

    it('keeps an unlocked session when a later check fails without a 401', async () => {
      setAdminSession('unlocked');
      vi.mocked(adminApi.verify).mockRejectedValue(createAxiosError(500, 'Boom'));

      await verifyAdminSession();

      expect(getAdminSessionSnapshot().status).toBe('unlocked');
    });

    it('drops the result when the session changed while the request was in flight', async () => {
      setAdminSession('locked');
      let rejectVerify: (error: unknown) => void = () => undefined;
      vi.mocked(adminApi.verify).mockReturnValue(
        new Promise((_resolve, reject) => {
          rejectVerify = reject;
        }),
      );

      const verification = verifyAdminSession();
      setAdminSession('unlocked');
      rejectVerify(createAxiosError(401, 'Unauthorized'));
      await verification;

      expect(getAdminSessionSnapshot().status).toBe('unlocked');
    });

    it('shares one request between overlapping calls', async () => {
      setAdminSession('locked');
      vi.mocked(adminApi.verify).mockResolvedValue(undefined);

      await Promise.all([verifyAdminSession(), verifyAdminSession()]);

      expect(adminApi.verify).toHaveBeenCalledTimes(1);
    });
  });

  describe('subscribeToAdminSessionChecks', () => {
    it('asks for a check when the tab becomes visible', () => {
      const onCheckNeeded = vi.fn();
      const unsubscribe = subscribeToAdminSessionChecks(onCheckNeeded);

      setVisibility('hidden');
      expect(onCheckNeeded).not.toHaveBeenCalled();
      setVisibility('visible');
      expect(onCheckNeeded).toHaveBeenCalledTimes(1);

      unsubscribe();
    });

    it('asks for a check only when the page is restored from the back/forward cache', () => {
      const onCheckNeeded = vi.fn();
      const unsubscribe = subscribeToAdminSessionChecks(onCheckNeeded);

      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
      expect(onCheckNeeded).not.toHaveBeenCalled();
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect(onCheckNeeded).toHaveBeenCalledTimes(1);

      unsubscribe();
    });

    it('asks for a check when another tab announces a change', async () => {
      const onCheckNeeded = vi.fn();
      const unsubscribe = subscribeToAdminSessionChecks(onCheckNeeded);
      const otherTab = new BroadcastChannel('bingo-admin-session');

      otherTab.postMessage('changed');

      await waitFor(() => expect(onCheckNeeded).toHaveBeenCalledTimes(1));
      otherTab.close();
      unsubscribe();
    });

    it('announces changes to the other tabs but not to itself', async () => {
      const onCheckNeeded = vi.fn();
      const unsubscribe = subscribeToAdminSessionChecks(onCheckNeeded);
      const otherTab = new BroadcastChannel('bingo-admin-session');
      const onOtherTabMessage = vi.fn();
      otherTab.addEventListener('message', onOtherTabMessage);

      announceAdminSessionChange();

      await waitFor(() => expect(onOtherTabMessage).toHaveBeenCalledTimes(1));
      expect(onCheckNeeded).not.toHaveBeenCalled();
      otherTab.close();
      unsubscribe();
    });

    it('stops asking after unsubscribing', () => {
      const onCheckNeeded = vi.fn();
      const unsubscribe = subscribeToAdminSessionChecks(onCheckNeeded);

      unsubscribe();
      setVisibility('visible');

      expect(onCheckNeeded).not.toHaveBeenCalled();
    });
  });
});
