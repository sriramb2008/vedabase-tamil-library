import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

export interface GitHubStorageConfig {
  token: string;
  /** "owner/repo" */
  repo: string;
  branch: string;
  basePath: string;
  apiBaseUrl: string;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  projectRoot: string;
  dataDir: string;
  storageDir: string;
  distDir: string;
  dbFile: string;
  storageDriver: 'local' | 'github-private';
  github: GitHubStorageConfig | null;
  bookSourceDir: string;
  stagingDir: string;
  sessionTtlHours: number;
  cookieSecure: 'auto' | 'true' | 'false';
  trustProxy: boolean;
  rateLimitEnabled: boolean;
  /** Maximum size for a single uploaded EPUB. */
  maxEpubBytes: number;
  /** Maximum size for an uploaded cover image. */
  maxCoverBytes: number;
  /** Maximum number of EPUB files accepted in one multi-file admin upload. */
  maxUploadFiles: number;
  publicOrigin?: string;
}

function envStr(name: string): string | undefined {
  const v = process.env[name];
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

function envInt(name: string, fallback: number): number {
  const raw = envStr(name);
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = envStr(name)?.toLowerCase();
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}

/**
 * Load configuration from environment variables (and an optional local .env file).
 * Secrets are read here on the server only and are never sent to the client.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, opts?: { loadDotenv?: boolean }): AppConfig {
  if (opts?.loadDotenv !== false) {
    dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });
  }
  void env;
  const projectRoot = PROJECT_ROOT;
  const dataDir = path.resolve(projectRoot, envStr('DATA_DIR') ?? 'data');
  const storageDir = path.resolve(projectRoot, envStr('STORAGE_DIR') ?? 'storage');
  const driverRaw = (envStr('STORAGE_DRIVER') ?? 'local').toLowerCase();
  const storageDriver = driverRaw === 'github-private' ? 'github-private' : 'local';

  let github: GitHubStorageConfig | null = null;
  if (storageDriver === 'github-private') {
    const token = envStr('GITHUB_TOKEN');
    const repo = envStr('GITHUB_REPO');
    if (!token || !repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      throw new Error(
        'STORAGE_DRIVER=github-private requires GITHUB_TOKEN and GITHUB_REPO ("owner/repo"), and the repository must be private. No books were uploaded.',
      );
    }
    github = {
      token,
      repo,
      branch: envStr('GITHUB_BRANCH') ?? 'main',
      basePath: (envStr('GITHUB_BASE_PATH') ?? 'library').replace(/^\/+|\/+$/g, ''),
      apiBaseUrl: (envStr('GITHUB_API_BASE_URL') ?? 'https://api.github.com').replace(/\/+$/, ''),
    };
  }

  const cookieSecureRaw = (envStr('COOKIE_SECURE') ?? 'auto').toLowerCase();
  const cookieSecure: AppConfig['cookieSecure'] =
    cookieSecureRaw === 'true' ? 'true' : cookieSecureRaw === 'false' ? 'false' : 'auto';

  return {
    nodeEnv: envStr('NODE_ENV') ?? 'development',
    port: envInt('PORT', 8787),
    host: envStr('HOST') ?? '127.0.0.1',
    projectRoot,
    dataDir,
    storageDir,
    distDir: path.resolve(projectRoot, envStr('DIST_DIR') ?? 'dist'),
    dbFile: path.resolve(dataDir, 'vedabase.sqlite'),
    storageDriver,
    github,
    bookSourceDir: path.resolve(projectRoot, envStr('BOOK_SOURCE_DIR') ?? path.join('..', 'Book')),
    stagingDir: path.resolve(projectRoot, envStr('STAGING_DIR') ?? 'staging'),
    sessionTtlHours: envInt('SESSION_TTL_HOURS', 12),
    cookieSecure,
    trustProxy: envBool('TRUST_PROXY', false),
    rateLimitEnabled: !envBool('RATE_LIMIT_DISABLED', false),
    maxEpubBytes: envInt('MAX_EPUB_MB', 60) * 1024 * 1024,
    maxCoverBytes: envInt('MAX_COVER_MB', 3) * 1024 * 1024,
    maxUploadFiles: Math.min(50, envInt('MAX_UPLOAD_FILES', 20)),
    publicOrigin: envStr('PUBLIC_ORIGIN'),
  };
}

/**
 * Overrides used by tests so they never read the developer's real .env or touch real data.
 */
export function loadTestConfig(overrides: Partial<AppConfig> & { dataDir: string; storageDir: string }): AppConfig {
  const base = loadConfig({ ...process.env, STORAGE_DRIVER: 'local', RATE_LIMIT_DISABLED: '1' }, { loadDotenv: false });
  return {
    ...base,
    nodeEnv: 'test',
    rateLimitEnabled: false,
    storageDriver: 'local',
    github: null,
    cookieSecure: 'false',
    ...overrides,
    dbFile: overrides.dbFile ?? path.join(overrides.dataDir, 'test.sqlite'),
    distDir: overrides.distDir ?? path.join(overrides.dataDir, 'no-dist'),
  };
}
