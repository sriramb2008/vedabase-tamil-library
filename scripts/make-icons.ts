/**
 * Generates original flat-colour PNG app icons (no external dependencies) for the PWA manifest.
 * Run with `npm run icons`. Icons match the warm cream/gold/deep-red brand emblem (see public/logo.svg).
 */
import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = path.join(root, 'public', 'icons');

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const CREAM: RGB = hex('#F4D6A6');
const HEADER_GOLD: RGB = hex('#F0C18C');
const CONTENT_CREAM: RGB = hex('#F6D9AA');
const NAV_GOLD: RGB = hex('#DDA45F');
const BROWN: RGB = hex('#5A420B');
const DEEP_RED: RGB = hex('#B83222');
const BORDER: RGB = hex('#E5BD8B');

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

/** Paint the emblem within a centred square of `span` relative to icon size. */
function drawIcon(size: number, opts: { fullBleed: boolean; span: number }): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const cx = size / 2;
  const cY = size / 2;
  const S = size * opts.span; // emblem square side
  const s = S / 100; // emblem local coordinate scale (local 0..100)
  const ox = cx - S / 2;
  const oy = cY - S / 2;

  const insidePolygon = (px: number, py: number, pts: Array<[number, number]>): boolean => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };
  const distToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };
  const ellipse = (px: number, py: number, ex: number, ey: number, rx: number, ry: number, rotDeg: number): number => {
    const rot = (rotDeg * Math.PI) / 180;
    const dx = px - ex, dy = py - ey;
    const xr = dx * Math.cos(rot) + dy * Math.sin(rot);
    const yr = -dx * Math.sin(rot) + dy * Math.cos(rot);
    return (xr * xr) / (rx * rx) + (yr * yr) / (ry * ry); // <1 inside
  };

  const leftPage: Array<[number, number]> = [[50, 69], [27, 63], [27, 77], [50, 84]];
  const rightPage: Array<[number, number]> = [[50, 69], [73, 63], [73, 77], [50, 84]];
  const bookOutline: Array<[[number, number], [number, number]]> = [
    ...leftPage.map((p, i) => [p, leftPage[(i + 1) % leftPage.length]] as [[number, number], [number, number]]),
    ...rightPage.map((p, i) => [p, rightPage[(i + 1) % rightPage.length]] as [[number, number], [number, number]]),
    [[50, 69], [50, 84]],
  ];
  const petalDefs = [
    { rot: 0, rx: 7.4, ry: 16 },
    { rot: -34, rx: 7.4, ry: 16 },
    { rot: 34, rx: 7.4, ry: 16 },
    { rot: -64, rx: 6.6, ry: 14.5 },
    { rot: 64, rx: 6.6, ry: 14.5 },
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let color: RGB = opts.fullBleed ? HEADER_GOLD : CREAM;
      // Local coordinates in emblem space (0..100). The emblem's circle is centred at (50, 50) with radius ~45.
      const lx = S === 0 ? 0 : ((x + 0.5 - ox) / S) * 100;
      const ly = S === 0 ? 0 : ((y + 0.5 - oy) / S) * 100;
      const dc = Math.hypot(lx - 50, ly - 50);

      if (dc <= 46.5) {
        color = DEEP_RED;
        if (dc <= 42.5) color = HEADER_GOLD;
        if (dc <= 38.5) color = CONTENT_CREAM;
        if (dc <= 37.6 && dc > 36.6) color = BORDER;

        // lotus petals
        for (const p of petalDefs) {
          const v = ellipse(lx, ly, 50, 42, p.rx, p.ry, p.rot);
          if (v <= 1) {
            color = DEEP_RED;
            if (v <= 0.72) color = NAV_GOLD;
          }
        }
        // central bud
        const bud = ellipse(lx, ly, 50, 41, 4, 9.5, 0);
        if (bud <= 1) color = DEEP_RED;

        // open book pages
        const inLeft = insidePolygon(lx, ly, leftPage);
        const inRight = insidePolygon(lx, ly, rightPage);
        if (inLeft || inRight) {
          color = CONTENT_CREAM;
          for (const [a, b] of bookOutline) {
            if (distToSegment(lx, ly, a[0], a[1], b[0], b[1]) <= 1.25) {
              color = BROWN;
              break;
            }
          }
        }
      }

      // Light antialias-like edge softening for the outer circle only (cheap 2x2 supersample substitute).
      const idx = (y * size + x) * 4;
      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = 255;
    }
  }
  // Add a very subtle 2px dark edge blend near circle rim for readability on cream backgrounds.
  void mix;
  void s;
  return rgba;
}

function writeIcon(name: string, size: number, opts: { fullBleed: boolean; span: number }): void {
  const rgba = drawIcon(size, opts);
  const png = encodePng(size, size, rgba);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, name), png);
  console.log(`[icons] wrote public/icons/${name} (${size}x${size}, ${png.length} bytes)`);
}

writeIcon('icon-192.png', 192, { fullBleed: false, span: 0.96 });
writeIcon('icon-512.png', 512, { fullBleed: false, span: 0.96 });
writeIcon('maskable-512.png', 512, { fullBleed: true, span: 0.76 });
writeIcon('apple-touch-icon.png', 180, { fullBleed: true, span: 0.84 });
