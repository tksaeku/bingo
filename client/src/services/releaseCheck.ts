/** Selects the page's entry module script; its hashed `src` changes with every release. */
const ENTRY_SCRIPT_SELECTOR = 'script[type="module"][src]';

/** The entry script `src` in an HTML page, or null when it has none. */
export function getEntryScriptSource(html: string): string | null {
  const page = new DOMParser().parseFromString(html, 'text/html');
  return page.querySelector(ENTRY_SCRIPT_SELECTOR)?.getAttribute('src') ?? null;
}

/**
 * True when the server now serves a page whose entry script differs from the one this tab loaded.
 * Resolves false when either script is unknown or the page cannot be fetched.
 */
export async function getIsNewReleaseAvailable(): Promise<boolean> {
  const loadedSource = document.querySelector(ENTRY_SCRIPT_SELECTOR)?.getAttribute('src') ?? null;
  if (loadedSource === null) {
    return false;
  }
  try {
    const response = await fetch('/', { cache: 'no-cache' });
    if (!response.ok) {
      return false;
    }
    const latestSource = getEntryScriptSource(await response.text());
    return latestSource !== null && latestSource !== loadedSource;
  } catch {
    return false;
  }
}
