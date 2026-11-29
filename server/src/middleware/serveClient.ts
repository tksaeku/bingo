import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';

/** Built client location relative to this file (same depth from `server/src` and `server/dist`). */
export const DEFAULT_CLIENT_DIST_PATH = path.resolve(__dirname, '../../../client/dist');

/** Hashed build assets never change, so browsers may cache them for a year. */
const ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * `index.html` must always be revalidated so a new release is picked up immediately. Revalidation
 * relies on an ETag computed from the page's content: the build stamps every file with the same
 * modification time and releases produce pages of the same size, so a size-and-mtime ETag (the
 * `express.static` default) would match across releases and keep browsers on the old page.
 */
const INDEX_CACHE_CONTROL = 'no-cache';

/**
 * Serves the built client: static files from `clientDistPath`, plus an SPA fallback that returns
 * `index.html` for any other GET outside `/api`. Returns `null` when the build directory is missing
 * (local API-only development and tests), so the server still runs without a client build.
 * `index.html` is read once at startup and sent from memory, so Express derives its ETag from the
 * content and sends no Last-Modified date.
 */
export function createClientRouter(clientDistPath: string): Router | null {
  const indexPath = path.join(clientDistPath, 'index.html');
  if (!existsSync(indexPath)) {
    return null;
  }

  const indexHtml = readFileSync(indexPath, 'utf8');
  const sendIndex = (response: Response): void => {
    response.setHeader('Cache-Control', INDEX_CACHE_CONTROL);
    response.type('html').send(indexHtml);
  };

  const router = express.Router();

  router.get('/index.html', (_request: Request, response: Response): void => {
    sendIndex(response);
  });

  router.use(
    express.static(clientDistPath, {
      index: false,
      setHeaders: (response: Response): void => {
        response.setHeader('Cache-Control', ASSET_CACHE_CONTROL);
      },
    }),
  );

  router.use((request: Request, response: Response, next: NextFunction): void => {
    const isPageRequest = request.method === 'GET' && !request.path.startsWith('/api');
    if (!isPageRequest) {
      next();
      return;
    }
    sendIndex(response);
  });

  return router;
}
