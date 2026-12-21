import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { HealthResponse, TriggerUpdateResponse } from '@ptt/shared';
import type { TrackerService } from '../services/trackerService.js';
import type { UpdateService } from '../services/updateService.js';
import { createApiKeyHook } from '../auth.js';
import { validationError } from '../errors.js';

const statusQuerySchema = z.object({
  status: z.enum(['active', 'completed', 'all']).optional().default('all'),
});

const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.'),
  notes: z.string().nullable().optional(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name cannot be empty.').optional(),
  notes: z.string().nullable().optional(),
  status: z.enum(['active', 'completed']).optional(),
});

const createEntrySchema = z.object({
  startedAt: z.string().min(1, 'Start time is required.'),
  endedAt: z.string().min(1, 'End time is required.'),
  note: z.string().nullable().optional(),
});

const updateEntrySchema = z.object({
  startedAt: z.string().min(1).optional(),
  endedAt: z.string().min(1).nullable().optional(),
  note: z.string().nullable().optional(),
});

function parseIdParam(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw validationError('Invalid numeric ID parameter.');
  }
  const id = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw validationError('Invalid numeric ID parameter.');
  }
  return id;
}

export interface ApiRoutesOptions {
  service: TrackerService;
  updateService: UpdateService;
  apiKey: string | null;
  requireApiKeyForUi: boolean;
  appVersion: string;
  gitSha: string;
}

export async function registerApiRoutes(
  app: FastifyInstance,
  options: ApiRoutesOptions
): Promise<void> {
  const { service, updateService, apiKey, requireApiKeyForUi, appVersion, gitSha } = options;

  app.get('/api/health', async () => {
    const response: HealthResponse = {
      status: 'ok',
      version: appVersion,
      gitSha,
      timestamp: new Date().toISOString(),
    };
    return response;
  });

  app.register(async function managementPlugin(instance) {
    if (requireApiKeyForUi && apiKey) {
      instance.addHook('preHandler', createApiKeyHook(apiKey));
    }

    instance.get('/api/projects', async (request) => {
      const { status } = statusQuerySchema.parse(request.query);
      const projects = service.listProjects(status);
      return { projects };
    });

    instance.post('/api/projects', async (request, reply) => {
      const body = createProjectSchema.parse(request.body);
      const project = service.createProject(body);
      return reply.status(201).send({ project });
    });

    instance.get('/api/projects/:id', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      const project = service.getProjectDetail(id);
      return { project };
    });

    instance.patch('/api/projects/:id', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      const body = updateProjectSchema.parse(request.body);
      const project = service.updateProject(id, body);
      return { project };
    });

    instance.delete('/api/projects/:id', async (request, reply) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      service.deleteProject(id);
      return reply.status(204).send();
    });

    instance.post('/api/projects/:id/start', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      return service.startProjectById(id);
    });

    instance.post('/api/projects/:id/stop', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      return service.stopProjectById(id);
    });

    instance.post('/api/projects/:id/complete', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      return service.completeProjectById(id);
    });

    instance.post('/api/projects/:id/entries', async (request, reply) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      const body = createEntrySchema.parse(request.body);
      const result = service.createTimeEntry(id, body);
      return reply.status(201).send(result);
    });

    instance.patch('/api/time-entries/:id', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      const body = updateEntrySchema.parse(request.body);
      return service.updateTimeEntry(id, body);
    });

    instance.delete('/api/time-entries/:id', async (request) => {
      const id = parseIdParam((request.params as { id?: string }).id);
      const project = service.deleteTimeEntry(id);
      return { project };
    });

    instance.get('/api/update/status', async (request) => {
      const query = request.query as { refresh?: string };
      const forceRefresh = query.refresh === 'true' || query.refresh === '1';
      return updateService.getStatus(forceRefresh);
    });

    instance.post('/api/update/trigger', async (_request, reply) => {
      updateService.triggerUpdate();
      const response: TriggerUpdateResponse = {
        ok: true,
        message: 'Update triggered. The server will restart shortly.',
      };
      return reply.status(202).send(response);
    });
  });
}
