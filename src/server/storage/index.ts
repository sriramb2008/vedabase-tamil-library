import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Storage adapter interface. The reader never talks to a storage provider directly: it only
 * receives content through the backend API, so the provider can be swapped without client changes.
 */
export interface StorageAdapter {
  readonly kind: string;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/;

/** Storage keys are server-generated relative paths. Reject traversal and odd characters. */
export function assertValidStorageKey(key: string): void {
  if (
    !key ||
    key.length > 300 ||
    !KEY_PATTERN.test(key) ||
    key.includes('..') ||
    key.includes('\\') ||
    key.endsWith('/') ||
    key.includes('//')
  ) {
    throw new Error(`Invalid storage key: ${JSON.stringify(key)}`);
  }
}

/** Private local-disk storage. Default driver; nothing leaves this computer. */
export class LocalPrivateStorage implements StorageAdapter {
  readonly kind = 'local';
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = path.resolve(rootDir);
  }

  private resolveKey(key: string): string {
    assertValidStorageKey(key);
    const target = path.resolve(this.root, ...key.split('/'));
    const rootWithSep = this.root.endsWith(path.sep) ? this.root : this.root + path.sep;
    if (!target.startsWith(rootWithSep)) {
      throw new Error('Storage key resolves outside the storage root');
    }
    return target;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.resolveKey(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
  }

  async get(key: string): Promise<Buffer | null> {
    const target = this.resolveKey(key);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    const target = this.resolveKey(key);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.resolveKey(key);
    try {
      await fs.unlink(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
}

export interface GitHubPrivateStorageOptions {
  token: string;
  /** "owner/repo" */
  repo: string;
  branch: string;
  basePath: string;
  apiBaseUrl: string;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Optional adapter that keeps master files in a PRIVATE GitHub repository using the server-side
 * Contents API. The token never leaves the server. Disabled unless STORAGE_DRIVER=github-private.
 */
export class GitHubPrivateStorage implements StorageAdapter {
  readonly kind = 'github-private';
  private readonly token: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly basePath: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: GitHubPrivateStorageOptions) {
    if (!opts.token) throw new Error('GitHub storage requires a token');
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(opts.repo)) throw new Error('GitHub storage requires repo "owner/name"');
    this.token = opts.token;
    this.repo = opts.repo;
    this.branch = opts.branch || 'main';
    this.basePath = (opts.basePath || '').replace(/^\/+|\/+$/g, '');
    this.apiBaseUrl = (opts.apiBaseUrl || 'https://api.github.com').replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private fullPath(key: string): string {
    assertValidStorageKey(key);
    return this.basePath ? `${this.basePath}/${key}` : key;
  }

  private contentsUrl(key: string): string {
    const encodedPath = this.fullPath(key)
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${this.apiBaseUrl}/repos/${this.repo}/contents/${encodedPath}`;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'bhaktivedanta-vedabase-tamil',
    };
  }

  private async fetchContentMeta(key: string): Promise<{ sha: string; content?: string; encoding?: string } | null> {
    const res = await this.fetchImpl(`${this.contentsUrl(key)}?ref=${encodeURIComponent(this.branch)}`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub storage GET failed (${res.status})`);
    return (await res.json()) as { sha: string; content?: string; encoding?: string };
  }

  async put(key: string, data: Buffer, contentType?: string): Promise<void> {
    const existing = await this.fetchContentMeta(key);
    const body: Record<string, unknown> = {
      message: `library: store ${key}`,
      content: data.toString('base64'),
      branch: this.branch,
    };
    if (existing?.sha) body.sha = existing.sha;
    const res = await this.fetchImpl(this.contentsUrl(key), {
      method: 'PUT',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`GitHub storage PUT failed (${res.status}${contentType ? `, ${contentType}` : ''})`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const meta = await this.fetchContentMeta(key);
    if (!meta) return null;
    if (!meta.content || meta.encoding !== 'base64') {
      // Files larger than 1 MB may omit `content`; fetch the raw blob via the git blobs endpoint.
      const blobRes = await this.fetchImpl(`${this.contentsUrl(key)}`, {
        method: 'GET',
        headers: { ...this.headers(), Accept: 'application/vnd.github.raw+json' },
      });
      if (blobRes.status === 404) return null;
      if (!blobRes.ok) throw new Error(`GitHub storage GET failed (${blobRes.status})`);
      return Buffer.from(await blobRes.arrayBuffer());
    }
    return Buffer.from(meta.content.replace(/\s/g, ''), 'base64');
  }

  async exists(key: string): Promise<boolean> {
    return (await this.fetchContentMeta(key)) !== null;
  }

  async delete(key: string): Promise<void> {
    const existing = await this.fetchContentMeta(key);
    if (!existing) return;
    const res = await this.fetchImpl(this.contentsUrl(key), {
      method: 'DELETE',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `library: delete ${key}`, sha: existing.sha, branch: this.branch }),
    });
    if (!res.ok && res.status !== 404) throw new Error(`GitHub storage DELETE failed (${res.status})`);
  }
}
