import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { UpdateService } from '../src/services/updateService.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('UpdateService and update routes', () => {
  it('detects when a newer GHCR image revision is available', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://ghcr.io/token')) {
        return jsonResponse({ token: 'anon-token' });
      }
      if (url.endsWith('/manifests/latest')) {
        return jsonResponse({
          manifests: [
            {
              digest: 'sha256:amd64manifest',
              platform: { os: 'linux', architecture: 'amd64' },
            },
          ],
        });
      }
      if (url.endsWith('/manifests/sha256:amd64manifest')) {
        return jsonResponse({
          config: { digest: 'sha256:configblob' },
        });
      }
      if (url.endsWith('/blobs/sha256:configblob')) {
        return jsonResponse({
          config: {
            Labels: {
              'org.opencontainers.image.revision': '9999999abcdef0123456789',
              'org.opencontainers.image.version': 'v1.2.0',
            },
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const updateService = new UpdateService({
      currentVersion: 'master-1111111',
      currentSha: '1111111',
      imageRepo: 'wattyrev/project-time-tracker',
      imageTag: 'latest',
      watchtowerUrl: 'http://updater:8080/v1/update',
      watchtowerApiToken: 'secret-token',
      fetchImpl: fetchMock,
    });

    const status = await updateService.getStatus();
    expect(status.updateAvailable).toBe(true);
    expect(status.latestSha).toBe('9999999');
    expect(status.latestVersion).toBe('v1.2.0');
    expect(status.canTriggerUpdate).toBe(true);
    expect(status.error).toBeNull();

    // Cached on second call
    await updateService.getStatus();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('reports updateAvailable=false when running the same SHA or a local build', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://ghcr.io/token')) {
        return jsonResponse({ token: 'anon-token' });
      }
      return jsonResponse({
        annotations: {
          'org.opencontainers.image.revision': 'abc1234deadbeef',
        },
      });
    });

    const sameShaService = new UpdateService({
      currentVersion: 'master-abc1234',
      currentSha: 'abc1234',
      imageRepo: 'wattyrev/project-time-tracker',
      imageTag: 'latest',
      watchtowerUrl: null,
      watchtowerApiToken: null,
      fetchImpl: fetchMock,
    });

    const sameStatus = await sameShaService.getStatus();
    expect(sameStatus.updateAvailable).toBe(false);
    expect(sameStatus.canTriggerUpdate).toBe(false);

    const localService = new UpdateService({
      currentVersion: 'dev',
      currentSha: 'local',
      imageRepo: 'wattyrev/project-time-tracker',
      imageTag: 'latest',
      watchtowerUrl: null,
      watchtowerApiToken: null,
      fetchImpl: fetchMock,
    });

    const localStatus = await localService.getStatus();
    expect(localStatus.updateAvailable).toBe(false);
  });

  it('exposes /api/update/status and /api/update/trigger via Fastify', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://ghcr.io/token')) {
        return jsonResponse({ token: 'anon-token' });
      }
      if (url.startsWith('https://ghcr.io/v2/')) {
        return jsonResponse({
          annotations: {
            'org.opencontainers.image.revision': 'fedcba9876543210',
          },
        });
      }
      return jsonResponse({ ok: true });
    });

    const db = openDatabase(':memory:');
    const config = loadConfig({
      APP_VERSION: 'master-1234567',
      GIT_SHA: '1234567',
    });

    const updateService = new UpdateService({
      currentVersion: config.appVersion,
      currentSha: config.gitSha,
      imageRepo: config.imageRepo,
      imageTag: config.imageTag,
      watchtowerUrl: 'http://updater:8080/v1/update',
      watchtowerApiToken: 'my-secret',
      fetchImpl: fetchMock,
    });

    const app = await buildApp({
      config,
      db,
      logger: false,
      updateService,
    });

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/update/status',
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toMatchObject({
      currentSha: '1234567',
      latestSha: 'fedcba9',
      updateAvailable: true,
      canTriggerUpdate: true,
    });

    const triggerRes = await app.inject({
      method: 'POST',
      url: '/api/update/trigger',
    });
    expect(triggerRes.statusCode).toBe(202);
    expect(triggerRes.json()).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('http://updater:8080/v1/update', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer my-secret',
      },
    });

    await app.close();
    db.close();
  });

  it('returns 503 from /api/update/trigger when Watchtower is not configured', async () => {
    const db = openDatabase(':memory:');
    const config = loadConfig({});
    const app = await buildApp({ config, db, logger: false });

    const res = await app.inject({
      method: 'POST',
      url: '/api/update/trigger',
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      ok: false,
      error: 'UPDATE_NOT_CONFIGURED',
    });

    await app.close();
    db.close();
  });
});
