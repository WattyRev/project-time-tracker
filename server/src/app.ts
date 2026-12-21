import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import type Database from 'better-sqlite3';
import type { ApiErrorResponse } from '@ptt/shared';
import type { AppConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { AppError } from './errors.js';
import { TrackerService } from './services/trackerService.js';
import { UpdateService } from './services/updateService.js';
import { registerApiRoutes } from './routes/apiRoutes.js';
import { registerHaRoutes } from './routes/haRoutes.js';

export interface BuildAppOptions {
  config: AppConfig;
  db?: Database.Database;
  now?: () => Date;
  logger?: boolean;
  updateService?: UpdateService;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config, now, logger = true } = options;

  const app = Fastify({ logger });
  const ownsDb = !options.db;
  const db = options.db ?? openDatabase(config.databasePath);
  const service = new TrackerService(db, now);
  const updateService =
    options.updateService ??
    new UpdateService({
      currentVersion: config.appVersion,
      currentSha: config.gitSha,
      imageRepo: config.imageRepo,
      imageTag: config.imageTag,
      watchtowerUrl: config.watchtowerUrl,
      watchtowerApiToken: config.watchtowerApiToken,
      now,
      onBackgroundError: (err) => app.log.error({ err }, 'Watchtower update request failed'),
    });

  await app.register(cors, { origin: true });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      const body: ApiErrorResponse = {
        ok: false,
        error: error.code,
        message: error.message,
      };
      return reply.status(error.statusCode).send(body);
    }

    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const message = firstIssue
        ? `${firstIssue.path.join('.') ? `${firstIssue.path.join('.')}: ` : ''}${firstIssue.message}`
        : 'Invalid request payload.';
      const body: ApiErrorResponse = {
        ok: false,
        error: 'VALIDATION_ERROR',
        message,
      };
      return reply.status(400).send(body);
    }

    // Fastify JSON parse / bad request errors
    if (
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof (error as { statusCode?: unknown }).statusCode === 'number' &&
      (error as { statusCode: number }).statusCode >= 400 &&
      (error as { statusCode: number }).statusCode < 500
    ) {
      const errObj = error as { statusCode: number; message?: string };
      const body: ApiErrorResponse = {
        ok: false,
        error: 'VALIDATION_ERROR',
        message: errObj.message ?? 'Bad request.',
      };
      return reply.status(errObj.statusCode).send(body);
    }

    app.log.error(error);
    const body: ApiErrorResponse = {
      ok: false,
      error: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred.',
    };
    return reply.status(500).send(body);
  });

  await registerHaRoutes(app, {
    service,
    apiKey: config.apiKey,
  });

  await registerApiRoutes(app, {
    service,
    updateService,
    apiKey: config.apiKey,
    requireApiKeyForUi: config.requireApiKeyForUi,
    appVersion: config.appVersion,
    gitSha: config.gitSha,
  });

  const indexHtmlPath = path.join(config.staticDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    await app.register(fastifyStatic, {
      root: config.staticDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        const body: ApiErrorResponse = {
          ok: false,
          error: 'NOT_FOUND',
          message: `Route ${request.method} ${request.url} not found.`,
        };
        return reply.status(404).send(body);
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((request, reply) => {
      const body: ApiErrorResponse = {
        ok: false,
        error: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found.`,
      };
      return reply.status(404).send(body);
    });
  }

  if (ownsDb) {
    app.addHook('onClose', async () => {
      db.close();
    });
  }

  return app;
}
