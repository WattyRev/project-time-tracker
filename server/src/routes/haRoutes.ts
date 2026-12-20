import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { formatDuration, type HaCommandResponse } from '@ptt/shared';
import type { TrackerService } from '../services/trackerService.js';
import { createApiKeyHook } from '../auth.js';

const haCommandBodySchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.'),
});

export interface HaRoutesOptions {
  service: TrackerService;
  apiKey: string | null;
}

export async function registerHaRoutes(
  app: FastifyInstance,
  options: HaRoutesOptions
): Promise<void> {
  const { service, apiKey } = options;
  const verifyApiKey = createApiKeyHook(apiKey);

  app.register(async function haPlugin(instance) {
    instance.addHook('preHandler', verifyApiKey);

    instance.post('/api/ha/create', async (request, reply) => {
      const { name } = haCommandBodySchema.parse(request.body);
      const project = service.createProject({ name });
      const response: HaCommandResponse = {
        ok: true,
        message: `Created project "${project.name}".`,
        project,
      };
      return reply.status(201).send(response);
    });

    instance.post('/api/ha/start', async (request, reply) => {
      const { name } = haCommandBodySchema.parse(request.body);
      const { project, entry } = service.startProjectByName(name);
      const response: HaCommandResponse = {
        ok: true,
        message: `Started project "${project.name}".`,
        project,
        entry,
      };
      return reply.status(200).send(response);
    });

    instance.post('/api/ha/stop', async (request, reply) => {
      const { name } = haCommandBodySchema.parse(request.body);
      const { project, entry } = service.stopProjectByName(name);
      const response: HaCommandResponse = {
        ok: true,
        message: `Stopped project "${project.name}". Session lasted ${formatDuration(entry.durationSeconds)}. Total time is ${formatDuration(project.totalSeconds)}.`,
        project,
        entry,
      };
      return reply.status(200).send(response);
    });

    instance.post('/api/ha/complete', async (request, reply) => {
      const { name } = haCommandBodySchema.parse(request.body);
      const { project, closedEntry } = service.completeProjectByName(name);
      const response: HaCommandResponse = {
        ok: true,
        message: `Completed project "${project.name}". Total time was ${formatDuration(project.totalSeconds)}.`,
        project,
        entry: closedEntry,
      };
      return reply.status(200).send(response);
    });
  });
}
