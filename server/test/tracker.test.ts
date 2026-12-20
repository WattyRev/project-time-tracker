import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';

function createTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    databasePath: ':memory:',
    apiKey: null,
    requireApiKeyForUi: false,
    appVersion: '0.1.0-test',
    gitSha: 'abc1234',
    staticDir: '/nonexistent-static-dir',
    ...overrides,
  };
}

class FakeClock {
  private currentMs: number;

  constructor(isoStart = '2026-12-20T10:00:00.000Z') {
    this.currentMs = Date.parse(isoStart);
  }

  now = (): Date => new Date(this.currentMs);

  advanceSeconds(seconds: number): void {
    this.currentMs += seconds * 1000;
  }

  advanceMinutes(minutes: number): void {
    this.advanceSeconds(minutes * 60);
  }
}

describe('Project Time Tracker API', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  async function setup(overrides: Partial<AppConfig> = {}) {
    const clock = new FakeClock();
    app = await buildApp({
      config: createTestConfig(overrides),
      now: clock.now,
      logger: false,
    });
    return { app, clock };
  }

  it('returns health metadata including version and gitSha', async () => {
    const { app } = await setup();
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.version).toBe('0.1.0-test');
    expect(body.gitSha).toBe('abc1234');
    expect(typeof body.timestamp).toBe('string');
  });

  it('handles full Home Assistant lifecycle: create, start, stop, complete with accurate duration', async () => {
    const { app, clock } = await setup();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      payload: { name: '  Essentials  ' },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().project.name).toBe('Essentials');
    expect(createRes.json().message).toBe('Created project "Essentials".');

    // Case-insensitive lookup for voice commands
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'essentials' },
    });
    expect(startRes.statusCode).toBe(200);
    expect(startRes.json().project.isRunning).toBe(true);

    clock.advanceMinutes(45);

    const stopRes = await app.inject({
      method: 'POST',
      url: '/api/ha/stop',
      payload: { name: 'ESSENTIALS' },
    });
    expect(stopRes.statusCode).toBe(200);
    expect(stopRes.json().project.isRunning).toBe(false);
    expect(stopRes.json().project.totalSeconds).toBe(45 * 60);
    expect(stopRes.json().entry.durationSeconds).toBe(45 * 60);

    // Second session, completed while still running (auto-stops timer)
    clock.advanceMinutes(10);
    await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'essentials' },
    });

    clock.advanceMinutes(30);
    const completeRes = await app.inject({
      method: 'POST',
      url: '/api/ha/complete',
      payload: { name: 'essentials' },
    });
    expect(completeRes.statusCode).toBe(200);
    const completed = completeRes.json();
    expect(completed.project.status).toBe('completed');
    expect(completed.project.isRunning).toBe(false);
    expect(completed.project.totalSeconds).toBe(75 * 60);
    expect(completed.entry.durationSeconds).toBe(30 * 60);
    expect(completed.message).toContain('1h 15m');
  });

  it('frees a project name upon completion while preserving historical builds', async () => {
    const { app, clock } = await setup();

    // Build #1
    const p1 = (
      await app.inject({
        method: 'POST',
        url: '/api/ha/create',
        payload: { name: 'Essentials' },
      })
    ).json().project;

    // Duplicate active name is rejected (case-insensitive)
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      payload: { name: 'essentials' },
    });
    expect(dupRes.statusCode).toBe(409);

    await app.inject({ method: 'POST', url: '/api/ha/start', payload: { name: 'essentials' } });
    clock.advanceMinutes(60);
    await app.inject({ method: 'POST', url: '/api/ha/complete', payload: { name: 'essentials' } });

    // Build #2 reuses the exact same name
    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      payload: { name: 'Essentials' },
    });
    expect(p2Res.statusCode).toBe(201);
    const p2 = p2Res.json().project;
    expect(p2.id).not.toBe(p1.id);

    // Both projects exist in history with distinct IDs and durations
    const listRes = await app.inject({ method: 'GET', url: '/api/projects?status=all' });
    expect(listRes.statusCode).toBe(200);
    const projects = listRes.json().projects;
    expect(projects).toHaveLength(2);
    const historical = projects.find((p: { id: number }) => p.id === p1.id);
    const current = projects.find((p: { id: number }) => p.id === p2.id);
    expect(historical.status).toBe('completed');
    expect(historical.totalSeconds).toBe(3600);
    expect(current.status).toBe('active');
    expect(current.totalSeconds).toBe(0);
  });

  it('allows concurrent timers across multiple projects but rejects duplicate open timers on the same project', async () => {
    const { app, clock } = await setup();

    await app.inject({ method: 'POST', url: '/api/ha/create', payload: { name: 'Kite A' } });
    await app.inject({ method: 'POST', url: '/api/ha/create', payload: { name: 'Kite B' } });

    const startA = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'Kite A' },
    });
    expect(startA.statusCode).toBe(200);

    // Starting Kite A again fails with 409
    const startAAgain = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'Kite A' },
    });
    expect(startAAgain.statusCode).toBe(409);

    clock.advanceMinutes(15);

    // Starting Kite B runs concurrently without stopping Kite A
    const startB = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'Kite B' },
    });
    expect(startB.statusCode).toBe(200);

    clock.advanceMinutes(20);

    const listRes = await app.inject({ method: 'GET', url: '/api/projects?status=active' });
    const projects = listRes.json().projects;
    const kiteA = projects.find((p: { name: string }) => p.name === 'Kite A');
    const kiteB = projects.find((p: { name: string }) => p.name === 'Kite B');
    expect(kiteA.isRunning).toBe(true);
    expect(kiteB.isRunning).toBe(true);
    expect(kiteA.totalSeconds).toBe(35 * 60);
    expect(kiteB.totalSeconds).toBe(20 * 60);
  });

  it('strictly rejects starting missing or completed projects and stopping idle projects', async () => {
    const { app } = await setup();

    const startMissing = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'ghost' },
    });
    expect(startMissing.statusCode).toBe(404);

    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/ha/create',
        payload: { name: 'Delta' },
      })
    ).json().project;

    const stopIdle = await app.inject({
      method: 'POST',
      url: '/api/ha/stop',
      payload: { name: 'Delta' },
    });
    expect(stopIdle.statusCode).toBe(409);

    await app.inject({ method: 'POST', url: '/api/ha/complete', payload: { name: 'Delta' } });

    // Voice start on completed project returns 404 (no active project)
    const haStartCompleted = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      payload: { name: 'Delta' },
    });
    expect(haStartCompleted.statusCode).toBe(404);

    // Direct ID start on completed project returns 409
    const idStartCompleted = await app.inject({
      method: 'POST',
      url: `/api/projects/${created.id}/start`,
    });
    expect(idStartCompleted.statusCode).toBe(409);
  });

  it('supports editing, manually adding, and deleting time entries to fix inaccuracies', async () => {
    const { app, clock } = await setup();

    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'Rev 1.5', notes: 'Blue and white sail' },
      })
    ).json().project;

    // Start timer and pretend user forgot to stop it for 12 hours
    const started = (
      await app.inject({ method: 'POST', url: `/api/projects/${project.id}/start` })
    ).json();
    const entryId = started.entry.id;

    clock.advanceMinutes(12 * 60);

    // User fixes forgotten timer by setting endedAt to 90 minutes after start
    const fixedEnd = new Date(Date.parse(started.entry.startedAt) + 90 * 60 * 1000).toISOString();
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/time-entries/${entryId}`,
      payload: { endedAt: fixedEnd, note: 'Forgot to stop timer after sewing' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().entry.durationSeconds).toBe(90 * 60);
    expect(patchRes.json().entry.note).toBe('Forgot to stop timer after sewing');
    expect(patchRes.json().project.isRunning).toBe(false);
    expect(patchRes.json().project.totalSeconds).toBe(90 * 60);

    // Rejects invalid timestamp order (endedAt <= startedAt)
    const invalidPatch = await app.inject({
      method: 'PATCH',
      url: `/api/time-entries/${entryId}`,
      payload: { endedAt: started.entry.startedAt },
    });
    expect(invalidPatch.statusCode).toBe(400);

    // Add manual missed entry
    const manualRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/entries`,
      payload: {
        startedAt: '2026-12-19T14:00:00.000Z',
        endedAt: '2026-12-19T14:30:00.000Z',
        note: 'Cutting panels',
      },
    });
    expect(manualRes.statusCode).toBe(201);
    expect(manualRes.json().project.totalSeconds).toBe(120 * 60);
    expect(manualRes.json().project.entryCount).toBe(2);

    // Delete manual entry
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/time-entries/${manualRes.json().entry.id}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().project.totalSeconds).toBe(90 * 60);
    expect(delRes.json().project.entryCount).toBe(1);
  });

  it('enforces optional API_KEY on /api/ha/* while keeping UI endpoints accessible by default', async () => {
    const { app } = await setup({ apiKey: 'super-secret-ha-key', requireApiKeyForUi: false });

    // Missing API key on /api/ha/* -> 401
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      payload: { name: 'Spar' },
    });
    expect(unauth.statusCode).toBe(401);

    // Wrong API key -> 401
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      headers: { 'x-api-key': 'wrong-key' },
      payload: { name: 'Spar' },
    });
    expect(wrong.statusCode).toBe(401);

    // Valid X-API-Key -> 201
    const withHeader = await app.inject({
      method: 'POST',
      url: '/api/ha/create',
      headers: { 'x-api-key': 'super-secret-ha-key' },
      payload: { name: 'Spar' },
    });
    expect(withHeader.statusCode).toBe(201);

    // Valid Authorization: Bearer -> 200
    const withBearer = await app.inject({
      method: 'POST',
      url: '/api/ha/start',
      headers: { authorization: 'Bearer super-secret-ha-key' },
      payload: { name: 'Spar' },
    });
    expect(withBearer.statusCode).toBe(200);

    // UI endpoint works on LAN without API key when requireApiKeyForUi is false
    const uiList = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(uiList.statusCode).toBe(200);
    expect(uiList.json().projects).toHaveLength(1);
  });
});
