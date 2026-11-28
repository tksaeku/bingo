import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../testSupport/createTestApp';
import { createClientRouter } from './serveClient';

/** Default index page for a throwaway build. */
const DEFAULT_INDEX_HTML = '<!doctype html><title>Bingo</title>';

/** Fixed modification time, matching a build that stamps every file with the same date. */
const BUILD_FILE_TIME = new Date(Date.UTC(1980, 0, 1));

/** Creates a throwaway client build with an index page and one hashed asset. */
function createClientBuild(indexHtml: string = DEFAULT_INDEX_HTML): string {
  const clientDistPath = mkdtempSync(path.join(tmpdir(), 'bingo-client-'));
  mkdirSync(path.join(clientDistPath, 'assets'));
  const indexPath = path.join(clientDistPath, 'index.html');
  writeFileSync(indexPath, indexHtml);
  utimesSync(indexPath, BUILD_FILE_TIME, BUILD_FILE_TIME);
  writeFileSync(path.join(clientDistPath, 'assets', 'index-abc123.js'), 'console.log("bingo");');
  return clientDistPath;
}

describe('serveClient', () => {
  describe('createClientRouter', () => {
    it('returns null when the build directory has no index.html', () => {
      const emptyPath = mkdtempSync(path.join(tmpdir(), 'bingo-empty-'));
      expect(createClientRouter(emptyPath)).toBeNull();
    });
  });

  describe('with a client build', () => {
    it('serves index.html at the root without long-term caching', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/');
      expect(response.status).toBe(200);
      expect(response.text).toContain('<title>Bingo</title>');
      expect(response.headers['cache-control']).toBe('no-cache');
    });

    it('serves a direct /index.html request without long-term caching', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/index.html');
      expect(response.status).toBe(200);
      expect(response.text).toContain('<title>Bingo</title>');
      expect(response.headers['cache-control']).toBe('no-cache');
    });

    it('gives same-size pages with the same file time different ETags', async () => {
      const firstRelease = createTestApp({ clientDistPath: createClientBuild('<script src="/assets/index-AAAA.js">') });
      const secondRelease = createTestApp({ clientDistPath: createClientBuild('<script src="/assets/index-BBBB.js">') });
      const firstResponse = await request(firstRelease.app).get('/stats');
      const secondResponse = await request(secondRelease.app).get('/stats');
      expect(firstResponse.headers.etag).toBeDefined();
      expect(firstResponse.headers.etag).not.toBe(secondResponse.headers.etag);
      expect(firstResponse.headers['last-modified']).toBeUndefined();
    });

    it('answers 304 when the browser already holds the current page', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const firstResponse = await request(app).get('/stats');
      const revalidation = await request(app).get('/stats').set('If-None-Match', firstResponse.headers.etag);
      expect(revalidation.status).toBe(304);
    });

    it('falls back to index.html for client-side routes', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/leaderboard');
      expect(response.status).toBe(200);
      expect(response.text).toContain('<title>Bingo</title>');
    });

    it('serves hashed assets with immutable caching', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/assets/index-abc123.js');
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toContain('immutable');
    });

    it('keeps the JSON 404 for unknown API routes', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/api/nope');
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Not found' });
    });

    it('still serves the API', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).get('/api/health');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: 'ok' });
    });

    it('does not answer non-GET page requests with index.html', async () => {
      const { app } = createTestApp({ clientDistPath: createClientBuild() });
      const response = await request(app).post('/leaderboard');
      expect(response.status).toBe(404);
    });
  });
});
