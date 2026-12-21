import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppConfig {
  port: number;
  host: string;
  databasePath: string;
  apiKey: string | null;
  requireApiKeyForUi: boolean;
  appVersion: string;
  gitSha: string;
  staticDir: string;
  imageRepo: string;
  imageTag: string;
  watchtowerUrl: string | null;
  watchtowerApiToken: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const portRaw = env.PORT ?? '3000';
  const port = Number.parseInt(portRaw, 10);
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${portRaw}`);
  }

  const apiKey = env.API_KEY?.trim() ? env.API_KEY.trim() : null;
  const watchtowerUrl = env.WATCHTOWER_URL?.trim() ? env.WATCHTOWER_URL.trim() : null;
  const watchtowerApiToken = env.WATCHTOWER_API_TOKEN?.trim()
    ? env.WATCHTOWER_API_TOKEN.trim()
    : null;
  const rawImageRepo = env.IMAGE_REPO?.trim() || 'wattyrev/project-time-tracker';
  const imageRepo = rawImageRepo.replace(/^ghcr\.io\//i, '');
  const imageTag = env.IMAGE_TAG?.trim() || 'latest';

  // Default staticDir resolves to <repo>/web/dist from server/src or server/dist
  const defaultStaticDir = path.resolve(__dirname, '../../web/dist');

  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    databasePath: env.DATABASE_PATH ?? './data/tracker.db',
    apiKey,
    requireApiKeyForUi: env.REQUIRE_API_KEY_FOR_UI === 'true',
    appVersion: env.APP_VERSION ?? 'dev',
    gitSha: env.GIT_SHA ?? 'local',
    staticDir: env.STATIC_DIR ?? defaultStaticDir,
    imageRepo,
    imageTag,
    watchtowerUrl,
    watchtowerApiToken,
  };
}
