import { useEffect } from 'react';
import { RELEASE_CHECK_MIN_INTERVAL_MS } from '../constants';
import { getIsNewReleaseAvailable } from '../services/releaseCheck';

/**
 * Reloads the page when the tab becomes visible again (or is restored from the back/forward cache)
 * and a newer release is live, so a tab kept alive in the background never runs an old build.
 * Checks at most once per `RELEASE_CHECK_MIN_INTERVAL_MS`. Production builds only.
 */
export function useReloadOnNewRelease(): void {
  useEffect(() => {
    if (!import.meta.env.PROD) {
      return undefined;
    }
    let lastCheckTime = Date.now();

    const checkForNewRelease = async (): Promise<void> => {
      const now = Date.now();
      if (now - lastCheckTime < RELEASE_CHECK_MIN_INTERVAL_MS) {
        return;
      }
      lastCheckTime = now;
      if (await getIsNewReleaseAvailable()) {
        window.location.reload();
      }
    };
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        void checkForNewRelease();
      }
    };
    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        void checkForNewRelease();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);
}
