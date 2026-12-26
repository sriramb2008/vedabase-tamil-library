import { sha256 } from '@noble/hashes/sha2.js';
import type { BookManifest, Catalogue, ContentBundle, ReadingUnit, Section, TocNode } from '../../shared/types';

export class SyncError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
  }
}

export interface LocalRef {
  bookId: string;
  version: number;
  checksum: string;
}

export interface SyncPlan {
  /** Published manifests that are not present locally or whose version/checksum changed. */
  toDownload: BookManifest[];
  /** Published manifests already present at the exact version and checksum. */
  upToDate: string[];
  /** Local books no longer present in the published catalogue (kept offline, clearly labelled). */
  missingFromCatalogue: string[];
}

/**
 * Decide what needs downloading. Only books whose manifest version/checksum differs from the
 * locally stored copy are included — unchanged books are never re-downloaded.
 */
export function planSync(catalogue: Catalogue, localBooks: LocalRef[]): SyncPlan {
  const localById = new Map(localBooks.map((l) => [l.bookId, l]));
  const catalogueIds = new Set<string>();
  const toDownload: BookManifest[] = [];
  const upToDate: string[] = [];

  for (const manifest of catalogue.books) {
    catalogueIds.add(manifest.bookId);
    const local = localById.get(manifest.bookId);
    if (!local || Number(local.version) !== Number(manifest.version) || local.checksum !== manifest.checksum) {
      toDownload.push(manifest);
    } else {
      upToDate.push(manifest.bookId);
    }
  }
  const missingFromCatalogue = localBooks.filter((l) => !catalogueIds.has(l.bookId)).map((l) => l.bookId);
  return { toDownload, upToDate, missingFromCatalogue };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/**
 * SHA-256 of a downloaded content bundle, as lowercase hex.
 * Uses Web Crypto when available (https / localhost) and falls back to the pure-JS
 * @noble/hashes implementation in insecure contexts such as a phone loading the app
 * from a LAN HTTP address, so checksum verification and offline downloads still work there.
 */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const digest = await subtle.digest('SHA-256', data);
      return bytesToHex(new Uint8Array(digest));
    } catch {
      // Fall through to the portable implementation below.
    }
  }
  return bytesToHex(sha256(new Uint8Array(data)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTocNode(value: unknown): value is TocNode {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.label !== 'string') return false;
  if (value.sectionId !== undefined && typeof value.sectionId !== 'string') return false;
  if (value.fragment !== undefined && typeof value.fragment !== 'string') return false;
  if (value.unitId !== undefined && typeof value.unitId !== 'string') return false;
  if (!Array.isArray(value.children)) return false;
  return value.children.every(isTocNode);
}

function isSection(value: unknown): value is Section {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.index === 'number' &&
    typeof value.html === 'string' &&
    typeof value.text === 'string'
  );
}

function isReadingUnit(value: unknown): value is ReadingUnit {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.index === 'number' &&
    typeof value.sectionId === 'string' &&
    Array.isArray(value.sectionIds) &&
    value.sectionIds.every((id) => typeof id === 'string') &&
    typeof value.sourceHref === 'string' &&
    typeof value.html === 'string' &&
    typeof value.charCount === 'number' &&
    (value.label === undefined || typeof value.label === 'string')
  );
}

function tocTargetsResolve(nodes: TocNode[], unitIds: Set<string>): boolean {
  return nodes.every(
    (node) => (node.unitId === undefined || unitIds.has(node.unitId)) && tocTargetsResolve(node.children, unitIds),
  );
}

/** Structural validation for an untrusted content bundle downloaded from the server. */
export function isContentBundle(value: unknown): value is ContentBundle {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== 1) return false;
  if (typeof value.bookId !== 'string' || typeof value.version !== 'number') return false;
  if (!isRecord(value.metadata) || typeof value.metadata.title !== 'string') return false;
  if (!Array.isArray(value.toc) || !value.toc.every(isTocNode)) return false;
  if (!Array.isArray(value.sections) || value.sections.length === 0) return false;
  if (!value.sections.every(isSection)) return false;
  if (!Array.isArray(value.units) || value.units.length === 0 || !value.units.every(isReadingUnit)) return false;
  const unitIds = new Set(value.units.map((unit) => unit.id));
  if (unitIds.size !== value.units.length) return false;
  return tocTargetsResolve(value.toc, unitIds);
}

export interface VerifiableManifest {
  bookId: string;
  version: number;
  checksum: string;
}

/**
 * Verify a downloaded content bundle against the catalogue checksum before it is stored or read,
 * then validate its structure and ensure it belongs to the expected book and version.
 */
export async function verifyBundleForManifest(buffer: ArrayBuffer, manifest: VerifiableManifest): Promise<ContentBundle> {
  let actual: string;
  try {
    actual = await sha256Hex(buffer);
  } catch {
    throw new SyncError('checksum_unavailable', 'கோப்பு சரிபார்ப்பு (checksum) செய்ய முடியவில்லை.');
  }
  if (!manifest.checksum || actual !== manifest.checksum.toLowerCase()) {
    throw new SyncError('checksum_mismatch', 'பதிவிறக்கிய கோப்பின் சரிபார்ப்பு (checksum) பொருந்தவில்லை; கோப்பு சேமிக்கப்படவில்லை.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(buffer));
  } catch {
    throw new SyncError('invalid_json', 'பதிவிறக்கிய உள்ளடக்கக் கோப்பு செல்லுபடியாகாத JSON.');
  }
  if (!isContentBundle(parsed)) {
    throw new SyncError('invalid_bundle', 'பதிவிறக்கிய உள்ளடக்கக் கோப்பு எதிர்பார்க்கப்பட்ட அமைப்பில் இல்லை.');
  }
  if (parsed.bookId !== manifest.bookId || Number(parsed.version) !== Number(manifest.version)) {
    throw new SyncError('manifest_mismatch', 'பதிவிறக்கிய நூல்/பதிப்பு பட்டியலுடன் பொருந்தவில்லை.');
  }
  return parsed;
}
