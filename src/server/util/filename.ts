/**
 * Decode a multipart upload filename that may have been decoded as latin1 by the multipart
 * parser while actually containing UTF-8 bytes (common with Tamil filenames). Also strips any
 * path components so uploaded names can never influence storage paths.
 */
export function normalizeUploadFilename(raw: string): string {
  let name = String(raw ?? '');
  name = name.replace(/\\/g, '/').split('/').pop() ?? '';
  if (name.length > 0 && /^[\u0000-\u00FF]*$/.test(name) && /[\u0080-\u00FF]/.test(name)) {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\uFFFD')) name = decoded;
  }
  name = name.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return name.slice(0, 255);
}

/** True when the filename has an .epub extension, compared case-insensitively. */
export function isEpubFilename(filename: string): boolean {
  return filename.toLowerCase().endsWith('.epub');
}

/** Basic extension → MIME map for raster cover images we accept. */
export function imageMimeForExtension(filename: string): string | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return null;
}

/** Detect image type from magic bytes (used for uploaded covers). */
export function sniffImageMime(data: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function extensionForImageMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'jpg';
}
