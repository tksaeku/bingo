import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RELEASE_CHECK_MIN_INTERVAL_MS } from '../constants';
import { getIsNewReleaseAvailable } from '../services/releaseCheck';
import { useReloadOnNewRelease } from './useReloadOnNewRelease';

vi.mock('../services/releaseCheck', () => ({
  getIsNewReleaseAvailable: vi.fn(),
}));

/** Fires a `visibilitychange` event that reports the tab as visible. */
function showTab(): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Replaces `window.location.reload` with a spy and returns it. */
function spyOnReload(): ReturnType<typeof vi.fn> {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  return reload;
}

/** Starts the clock at `startTime` and returns a function that moves it forward. */
function controlClock(startTime: number): (milliseconds: number) => void {
  let now = startTime;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  return (milliseconds: number): void => {
    now += milliseconds;
  };
}

describe('useReloadOnNewRelease', () => {
  it('reloads when the tab becomes visible and a newer release is live', async () => {
    vi.stubEnv('PROD', true);
    const advanceClock = controlClock(1_000_000);
    const reload = spyOnReload();
    vi.mocked(getIsNewReleaseAvailable).mockResolvedValue(true);
    renderHook(() => useReloadOnNewRelease());

    advanceClock(RELEASE_CHECK_MIN_INTERVAL_MS);
    showTab();

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('stays on the page when the release is current', async () => {
    vi.stubEnv('PROD', true);
    const advanceClock = controlClock(1_000_000);
    const reload = spyOnReload();
    vi.mocked(getIsNewReleaseAvailable).mockResolvedValue(false);
    renderHook(() => useReloadOnNewRelease());

    advanceClock(RELEASE_CHECK_MIN_INTERVAL_MS);
    showTab();

    await waitFor(() => expect(getIsNewReleaseAvailable).toHaveBeenCalledTimes(1));
    expect(reload).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('skips checks within the minimum interval', () => {
    vi.stubEnv('PROD', true);
    const advanceClock = controlClock(1_000_000);
    vi.mocked(getIsNewReleaseAvailable).mockResolvedValue(false);
    renderHook(() => useReloadOnNewRelease());

    advanceClock(RELEASE_CHECK_MIN_INTERVAL_MS - 1);
    showTab();

    expect(getIsNewReleaseAvailable).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('does nothing outside production builds', () => {
    vi.stubEnv('PROD', false);
    const advanceClock = controlClock(1_000_000);
    renderHook(() => useReloadOnNewRelease());

    advanceClock(RELEASE_CHECK_MIN_INTERVAL_MS);
    showTab();

    expect(getIsNewReleaseAvailable).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
