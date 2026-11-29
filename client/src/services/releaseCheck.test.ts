import { describe, expect, it, vi } from 'vitest';
import { getEntryScriptSource, getIsNewReleaseAvailable } from './releaseCheck';

/** A built page whose entry script is `source`. */
function createPage(source: string): string {
  return `<!doctype html><html><head><script type="module" crossorigin src="${source}"></script></head><body></body></html>`;
}

/** Puts an entry script for `source` into the current document, as the loaded build would. */
function loadEntryScript(source: string): void {
  const script = document.createElement('script');
  script.type = 'module';
  script.setAttribute('src', source);
  document.head.append(script);
}

/** Removes the entry scripts added by `loadEntryScript`. */
function removeEntryScripts(): void {
  document.head.querySelectorAll('script').forEach((script) => script.remove());
}

describe('releaseCheck', () => {
  describe('getEntryScriptSource', () => {
    it('reads the entry module script src', () => {
      expect(getEntryScriptSource(createPage('/assets/index-AAAA.js'))).toBe('/assets/index-AAAA.js');
    });

    it('returns null for a page without one', () => {
      expect(getEntryScriptSource('<!doctype html><title>Bingo</title>')).toBeNull();
    });
  });

  describe('getIsNewReleaseAvailable', () => {
    it('is true when the served page loads a different entry script', async () => {
      loadEntryScript('/assets/index-AAAA.js');
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(createPage('/assets/index-BBBB.js')));

      expect(await getIsNewReleaseAvailable()).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith('/', { cache: 'no-cache' });
      removeEntryScripts();
    });

    it('is false when the served page loads the same entry script', async () => {
      loadEntryScript('/assets/index-AAAA.js');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(createPage('/assets/index-AAAA.js')));

      expect(await getIsNewReleaseAvailable()).toBe(false);
      removeEntryScripts();
    });

    it('is false when the page cannot be fetched', async () => {
      loadEntryScript('/assets/index-AAAA.js');
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

      expect(await getIsNewReleaseAvailable()).toBe(false);
      removeEntryScripts();
    });

    it('is false when the server answers with an error', async () => {
      loadEntryScript('/assets/index-AAAA.js');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Unavailable', { status: 503 }));

      expect(await getIsNewReleaseAvailable()).toBe(false);
      removeEntryScripts();
    });

    it('is false without fetching when this tab has no entry script', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      expect(await getIsNewReleaseAvailable()).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
