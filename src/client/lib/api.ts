import type { AdminBook, BookToc } from '../../shared/types';
import type {
  AdminBookListResponse,
  AdminPreviewResponse,
  AdminSessionResponse,
  AuditEvent,
  BookStats,
  Catalogue,
  ParseWarning,
  SearchResponse,
} from '../../shared/types';

const API_BASE = '/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: string;
  body?: BodyInit | object;
  csrf?: string;
  signal?: AbortSignal;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    if (typeof FormData !== 'undefined' && opts.body instanceof FormData) {
      body = opts.body;
    } else if (typeof opts.body === 'string') {
      body = opts.body;
    } else if (opts.body instanceof Blob || opts.body instanceof ArrayBuffer || (typeof URLSearchParams !== 'undefined' && opts.body instanceof URLSearchParams)) {
      body = opts.body as BodyInit;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
  }
  if (opts.csrf) headers['X-CSRF-Token'] = opts.csrf;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network', 'இணைய இணைப்பு கிடைக்கவில்லை. ஆஃப்லைன் நூலகத்தைப் பயன்படுத்தலாம்.');
  }

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errorObj = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(
      res.status,
      errorObj?.code ?? `http_${res.status}`,
      errorObj?.message ?? `கோரிக்கை தோல்வியடைந்தது (${res.status}).`,
      errorObj?.details,
    );
  }
  return data as T;
}

/* ------------------------------ public API ------------------------------ */

const STATIC_API = '/static-api';

async function fetchStaticJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store', signal });
  if (!res.ok) throw new ApiError(res.status, `http_${res.status}`, `Static data not found (${res.status}).`);
  return (await res.json()) as T;
}

function shouldFallbackToStatic(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  // Network unavailable, static hosting, or a dev proxy with no backend.
  return err.status === 0 || err.status === 404 || err.status === 405 || err.status === 502 || err.status === 503 || err.status === 504;
}

function isApiPayload(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export async function fetchCatalogueApi(signal?: AbortSignal): Promise<Catalogue> {
  try {
    const data = await request<Catalogue>('/catalogue', { signal });
    if (data && Array.isArray((data as Catalogue).books)) return data;
    // Static hosting may rewrite /api/* to index.html (200 HTML) -> request() can return null-ish.
    return await fetchStaticJson<Catalogue>(`${STATIC_API}/catalogue.json`, signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    if (shouldFallbackToStatic(err)) return fetchStaticJson<Catalogue>(`${STATIC_API}/catalogue.json`, signal);
    throw err;
  }
}

export function searchApi(query: string, signal?: AbortSignal): Promise<SearchResponse> {
  return request<SearchResponse>(`/search?q=${encodeURIComponent(query)}`, { signal });
}

export async function fetchTocApi(bookId: string, signal?: AbortSignal): Promise<BookToc> {
  try {
    const data = await request<BookToc>(`/books/${encodeURIComponent(bookId)}/toc`, { signal });
    if (isApiPayload(data) && Array.isArray((data as BookToc).toc)) return data;
    return await fetchStaticJson<BookToc>(`${STATIC_API}/books/${encodeURIComponent(bookId)}/toc.json`, signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    if (shouldFallbackToStatic(err)) return fetchStaticJson<BookToc>(`${STATIC_API}/books/${encodeURIComponent(bookId)}/toc.json`, signal);
    throw err;
  }
}

export async function fetchContentBundle(bookId: string, signal?: AbortSignal): Promise<import('../../shared/types').ContentBundle> {
  const staticUrl = `${STATIC_API}/books/${encodeURIComponent(bookId)}/content.json`;
  try {
    const data = await request<import('../../shared/types').ContentBundle>(`/books/${encodeURIComponent(bookId)}/content`, { signal });
    if (data && typeof data === 'object' && Array.isArray((data as any).units) && Array.isArray((data as any).toc)) return data as any;
    return await fetchStaticJson(staticUrl, signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    if (shouldFallbackToStatic(err) || err instanceof ApiError) return fetchStaticJson(staticUrl, signal);
    throw err;
  }
}

export async function fetchContentBuffer(bookId: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const staticUrl = `${STATIC_API}/books/${encodeURIComponent(bookId)}/content.json`;
  try {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/books/${encodeURIComponent(bookId)}/content`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      const staticRes = await fetch(staticUrl, { cache: 'no-store', signal });
      if (!staticRes.ok) throw new ApiError(0, 'network', 'இணைய இணைப்பு கிடைக்கவில்லை. ஆஃப்லைன் நூலகத்தைப் பயன்படுத்தலாம்.');
      return staticRes.arrayBuffer();
    }
    if (res.ok) {
      const contentType = res.headers.get('content-type') ?? '';
      // On static hosting /api/* may rewrite to index.html (200 text/html).
      if (contentType.includes('text/html')) {
        const staticRes = await fetch(staticUrl, { cache: 'no-store', signal });
        if (staticRes.ok) return staticRes.arrayBuffer();
      }
      return res.arrayBuffer();
    }
    if (res.status === 404 || res.status === 405) {
      const staticRes = await fetch(staticUrl, { cache: 'no-store', signal });
      if (staticRes.ok) return staticRes.arrayBuffer();
    }
    throw new ApiError(
      res.status,
      res.status === 404 ? 'not_found' : `http_${res.status}`,
      res.status === 404
        ? 'இந்த நூல் இன்னும் வெளியிடப்படவில்லை அல்லது கிடைக்கவில்லை.'
        : `உள்ளடக்கத்தைப் பெற முடியவில்லை (${res.status}).`,
    );
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    if (err instanceof ApiError && err.status === 0) {
      const staticRes = await fetch(staticUrl, { cache: 'no-store', signal }).catch(() => null);
      if (staticRes?.ok) return staticRes.arrayBuffer();
    }
    throw err;
  }
}

/* ------------------------------ admin API ------------------------------ */

export interface UploadOutcome {
  status: 'imported' | 'unchanged' | 'duplicate' | 'rejected';
  bookId?: string;
  version?: number;
  title?: string;
  warnings?: ParseWarning[];
  stats?: BookStats;
  existingBookId?: string;
  code?: string;
  message?: string;
}

export interface UploadResponse {
  results: Array<{ originalFilename: string; outcome: UploadOutcome }>;
}

export interface ReplaceResponse {
  result: UploadOutcome;
  book: AdminBook | null;
}

export function adminLogin(username: string, password: string): Promise<AdminSessionResponse> {
  return request<AdminSessionResponse>('/admin/login', { method: 'POST', body: { username, password } });
}

export function adminMe(): Promise<AdminSessionResponse> {
  return request<AdminSessionResponse>('/admin/me');
}

export function adminLogout(csrf: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/admin/logout', { method: 'POST', csrf });
}

export function adminListBooks(): Promise<AdminBookListResponse> {
  return request<AdminBookListResponse>('/admin/books');
}

export function adminPreview(bookId: string): Promise<AdminPreviewResponse> {
  return request<AdminPreviewResponse>(`/admin/books/${encodeURIComponent(bookId)}/preview`);
}

export function adminAudit(limit = 100): Promise<{ events: AuditEvent[] }> {
  return request<{ events: AuditEvent[] }>(`/admin/audit?limit=${limit}`);
}

export function adminUploadBooks(files: File[], category: string, csrf: string): Promise<UploadResponse> {
  const form = new FormData();
  form.append('category', category);
  for (const file of files) form.append('files', file, file.name);
  return request<UploadResponse>('/admin/books', { method: 'POST', body: form, csrf });
}

export function adminReplaceBook(bookId: string, file: File, csrf: string): Promise<ReplaceResponse> {
  const form = new FormData();
  form.append('file', file, file.name);
  return request<ReplaceResponse>(`/admin/books/${encodeURIComponent(bookId)}/replace`, {
    method: 'POST',
    body: form,
    csrf,
  });
}

export interface MetadataPatch {
  title?: string;
  subtitle?: string | null;
  author?: string | null;
  translator?: string | null;
  publisher?: string | null;
  description?: string | null;
  language?: string;
  category?: string;
}

export function adminPatchBook(bookId: string, patch: MetadataPatch, csrf: string): Promise<{ book: AdminBook }> {
  return request<{ book: AdminBook }>(`/admin/books/${encodeURIComponent(bookId)}`, {
    method: 'PATCH',
    body: patch,
    csrf,
  });
}

export function adminPublishBook(bookId: string, csrf: string): Promise<{ book: AdminBook }> {
  return request<{ book: AdminBook }>(`/admin/books/${encodeURIComponent(bookId)}/publish`, {
    method: 'POST',
    csrf,
  });
}

export function adminUnpublishBook(bookId: string, csrf: string): Promise<{ book: AdminBook }> {
  return request<{ book: AdminBook }>(`/admin/books/${encodeURIComponent(bookId)}/unpublish`, {
    method: 'POST',
    csrf,
  });
}

export function adminDeleteBook(bookId: string, csrf: string): Promise<{ book: AdminBook }> {
  return request<{ book: AdminBook }>(`/admin/books/${encodeURIComponent(bookId)}`, {
    method: 'DELETE',
    csrf,
  });
}

export function adminUploadCover(bookId: string, file: File, csrf: string): Promise<{ book: AdminBook }> {
  const form = new FormData();
  form.append('file', file, file.name);
  return request<{ book: AdminBook }>(`/admin/books/${encodeURIComponent(bookId)}/cover`, {
    method: 'PUT',
    body: form,
    csrf,
  });
}

export function adminCoverUrl(bookId: string, cacheBust: string | number): string {
  return `${API_BASE}/admin/books/${encodeURIComponent(bookId)}/cover?v=${encodeURIComponent(String(cacheBust))}`;
}
