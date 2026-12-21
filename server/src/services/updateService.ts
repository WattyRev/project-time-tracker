import type { UpdateStatusResponse } from '@ptt/shared';
import { AppError } from '../errors.js';

const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

const MANIFEST_ACCEPT_HEADER = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

export interface UpdateServiceOptions {
  currentVersion: string;
  currentSha: string;
  imageRepo: string;
  imageTag: string;
  watchtowerUrl: string | null;
  watchtowerApiToken: string | null;
  cacheTtlMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  onBackgroundError?: (error: unknown) => void;
}

interface OciManifestDescriptor {
  digest?: string;
  platform?: {
    os?: string;
    architecture?: string;
  };
  annotations?: Record<string, string>;
}

interface OciManifest {
  manifests?: OciManifestDescriptor[];
  config?: {
    digest?: string;
  };
  annotations?: Record<string, string>;
}

interface OciImageConfig {
  config?: {
    Labels?: Record<string, string>;
  };
}

export class UpdateService {
  private readonly currentVersion: string;
  private readonly currentSha: string;
  private readonly imageRepo: string;
  private readonly imageTag: string;
  private readonly watchtowerUrl: string | null;
  private readonly watchtowerApiToken: string | null;
  private readonly cacheTtlMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly onBackgroundError?: (error: unknown) => void;

  private cachedStatus: UpdateStatusResponse | null = null;
  private cachedAtMs = 0;

  constructor(options: UpdateServiceOptions) {
    this.currentVersion = options.currentVersion;
    this.currentSha = options.currentSha;
    this.imageRepo = options.imageRepo;
    this.imageTag = options.imageTag;
    this.watchtowerUrl = options.watchtowerUrl;
    this.watchtowerApiToken = options.watchtowerApiToken;
    this.cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.onBackgroundError = options.onBackgroundError;
  }

  get canTriggerUpdate(): boolean {
    return Boolean(this.watchtowerUrl && this.watchtowerApiToken);
  }

  async getStatus(forceRefresh = false): Promise<UpdateStatusResponse> {
    const nowMs = this.now().getTime();
    if (!forceRefresh && this.cachedStatus && nowMs - this.cachedAtMs < this.cacheTtlMs) {
      return this.cachedStatus;
    }

    const checkedAt = new Date(nowMs).toISOString();

    try {
      const { revision, version } = await this.fetchLatestImageMetadata();
      const latestSha = revision ? revision.slice(0, 7) : null;
      const isLocalBuild =
        !this.currentSha || this.currentSha === 'local' || this.currentSha === 'dev';
      const updateAvailable = Boolean(
        latestSha &&
          !isLocalBuild &&
          revision &&
          !revision.startsWith(this.currentSha) &&
          latestSha !== this.currentSha
      );

      const status: UpdateStatusResponse = {
        currentVersion: this.currentVersion,
        currentSha: this.currentSha,
        latestSha,
        latestVersion: version,
        updateAvailable,
        canTriggerUpdate: this.canTriggerUpdate,
        checkedAt,
        error: null,
      };

      this.cachedStatus = status;
      this.cachedAtMs = nowMs;
      return status;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to check for updates.';
      const status: UpdateStatusResponse = {
        currentVersion: this.currentVersion,
        currentSha: this.currentSha,
        latestSha: null,
        latestVersion: null,
        updateAvailable: false,
        canTriggerUpdate: this.canTriggerUpdate,
        checkedAt,
        error: message,
      };
      this.cachedStatus = status;
      this.cachedAtMs = nowMs;
      return status;
    }
  }

  triggerUpdate(): void {
    if (!this.watchtowerUrl || !this.watchtowerApiToken) {
      throw new AppError(
        503,
        'UPDATE_NOT_CONFIGURED',
        'Watchtower updater is not configured on this server.'
      );
    }

    // Fire-and-forget: Watchtower recreates this container synchronously during /v1/update,
    // so awaiting the response would drop the client connection before returning 202.
    void this.fetchImpl(this.watchtowerUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.watchtowerApiToken}`,
      },
    }).catch((err) => {
      this.onBackgroundError?.(err);
    });
  }

  private async fetchLatestImageMetadata(): Promise<{
    revision: string | null;
    version: string | null;
  }> {
    const tokenUrl = `https://ghcr.io/token?service=ghcr.io&scope=repository:${encodeURIComponent(this.imageRepo)}:pull`;
    const tokenRes = await this.fetchWithTimeout(tokenUrl);
    if (!tokenRes.ok) {
      throw new Error(`GHCR token request failed with status ${tokenRes.status}`);
    }
    const tokenData = (await tokenRes.json()) as { token?: string };
    if (!tokenData.token) {
      throw new Error('GHCR token response did not include a token.');
    }

    const authHeaders = {
      Authorization: `Bearer ${tokenData.token}`,
      Accept: MANIFEST_ACCEPT_HEADER,
    };

    const manifestUrl = `https://ghcr.io/v2/${this.imageRepo}/manifests/${encodeURIComponent(this.imageTag)}`;
    const manifestRes = await this.fetchWithTimeout(manifestUrl, { headers: authHeaders });
    if (!manifestRes.ok) {
      throw new Error(`GHCR manifest request failed with status ${manifestRes.status}`);
    }

    let manifest = (await manifestRes.json()) as OciManifest;
    let revision = manifest.annotations?.['org.opencontainers.image.revision'] ?? null;
    let version = manifest.annotations?.['org.opencontainers.image.version'] ?? null;

    if (revision) {
      return { revision, version };
    }

    // If this is an OCI index / manifest list, resolve the linux/amd64 image manifest
    if (Array.isArray(manifest.manifests) && manifest.manifests.length > 0) {
      const target =
        manifest.manifests.find(
          (m) => m.platform?.os === 'linux' && m.platform?.architecture === 'amd64'
        ) ?? manifest.manifests[0];

      if (target?.digest) {
        const childUrl = `https://ghcr.io/v2/${this.imageRepo}/manifests/${target.digest}`;
        const childRes = await this.fetchWithTimeout(childUrl, { headers: authHeaders });
        if (!childRes.ok) {
          throw new Error(`GHCR child manifest request failed with status ${childRes.status}`);
        }
        manifest = (await childRes.json()) as OciManifest;
        revision = manifest.annotations?.['org.opencontainers.image.revision'] ?? revision;
        version = manifest.annotations?.['org.opencontainers.image.version'] ?? version;
        if (revision) {
          return { revision, version };
        }
      }
    }

    // Fall back to reading OCI labels from the image config blob
    const configDigest = manifest.config?.digest;
    if (!configDigest) {
      return { revision: null, version };
    }

    const blobUrl = `https://ghcr.io/v2/${this.imageRepo}/blobs/${configDigest}`;
    const blobRes = await this.fetchWithTimeout(blobUrl, {
      headers: { Authorization: `Bearer ${tokenData.token}` },
    });
    if (!blobRes.ok) {
      throw new Error(`GHCR config blob request failed with status ${blobRes.status}`);
    }

    const configData = (await blobRes.json()) as OciImageConfig;
    const labels = configData.config?.Labels ?? {};
    revision = labels['org.opencontainers.image.revision'] ?? null;
    version = labels['org.opencontainers.image.version'] ?? version;

    return { revision, version };
  }

  private fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    return this.fetchImpl(url, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timer);
    });
  }
}
