// Bytes and text: what the browser's TextDecoder / crypto.subtle / btoa give the web app, made to work on phones too
// (Hermes has no TextDecoder for every encoding, and no DecompressionStream).
import * as Crypto from 'expo-crypto';

import { decodeGb18030 } from './gb18030';

export const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const native = (label: string, fatal = false): ((u8: Uint8Array) => string) | null => {
  try {
    const TD = (globalThis as any).TextDecoder;
    if (!TD) return null;
    const d = new TD(label, { fatal });
    if (label !== 'utf-8' && String(d.encoding).toLowerCase() !== label) return null;
    return (u8) => d.decode(u8);
  } catch {
    return null;
  }
};

/** UTF-8 to text. fatal: throw on bytes that aren't UTF-8. */
export function utf8(u8: Uint8Array, fatal = false): string {
  const d = native('utf-8', fatal);
  if (d) return d(u8);
  let out = '';
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCharCode(...chunk);
    chunk.length = 0;
  };
  for (let i = 0; i < u8.length; ) {
    const b = u8[i];
    let cp = 0xfffd, n = 1;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b < 0xe0 && i + 1 < u8.length && (u8[i + 1] & 0xc0) === 0x80) { cp = ((b & 0x1f) << 6) | (u8[i + 1] & 0x3f); n = 2; }
    else if (b >= 0xe0 && b < 0xf0 && i + 2 < u8.length && (u8[i + 1] & 0xc0) === 0x80 && (u8[i + 2] & 0xc0) === 0x80) {
      cp = ((b & 0x0f) << 12) | ((u8[i + 1] & 0x3f) << 6) | (u8[i + 2] & 0x3f); n = 3;
    } else if (b >= 0xf0 && b < 0xf5 && i + 3 < u8.length && (u8[i + 1] & 0xc0) === 0x80 && (u8[i + 2] & 0xc0) === 0x80 && (u8[i + 3] & 0xc0) === 0x80) {
      cp = ((b & 0x07) << 18) | ((u8[i + 1] & 0x3f) << 12) | ((u8[i + 2] & 0x3f) << 6) | (u8[i + 3] & 0x3f); n = 4;
    } else if (fatal) throw new Error('not UTF-8');
    i += n;
    if (cp > 0xffff) { cp -= 0x10000; chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); } else chunk.push(cp);
    if (chunk.length > 8000) flush();
  }
  flush();
  return out;
}

// Windows-1252's 0x80–0x9f (the rest is Latin-1).
const CP1252 = [0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178];
export function windows1252(u8: Uint8Array): string {
  const d = native('windows-1252');
  if (d) return d(u8);
  let out = '';
  for (let i = 0; i < u8.length; i += 8000) {
    out += String.fromCharCode(...Array.from(u8.subarray(i, i + 8000), (b) => (b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80] : b)));
  }
  return out;
}

/** Text in a file: UTF-8 if it decodes cleanly, else the Chinese GB18030 encoding (most older Chinese .txt books) —
 * the browser's decoder, or on phones (whose TextDecoder knows only UTF-8) gb18030.ts's. */
export function decodeText(u8: Uint8Array): string {
  let text: string;
  try {
    text = utf8(u8, true);
  } catch {
    const gb = native('gb18030');
    text = gb ? gb(u8) : decodeGb18030(u8);
  }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

export const encodeUtf8 = (s: string) => {
  const TE = (globalThis as any).TextEncoder;
  if (TE) return new TE().encode(s) as Uint8Array;
  const out: number[] = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64(u8: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < u8.length; i += 3) {
    const n = (u8[i] << 16) | (u8[i + 1] << 8) | u8[i + 2];
    out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < u8.length) {
    const n = (u8[i] << 16) | ((u8[i + 1] || 0) << 8);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u8.length ? B64[(n >> 6) & 63] : '=') + '=';
  }
  return out;
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function imageType(d: Uint8Array): string | null {
  if (d[0] === 0xff && d[1] === 0xd8) return 'image/jpeg';
  if (d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47) return 'image/png';
  if (d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46) return 'image/gif';
  if (d[0] === 0x52 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x46 && d[8] === 0x57) return 'image/webp';
  if (d[0] === 0x3c) return 'image/svg+xml';
  return null;
}
export const dataUri = (u8: Uint8Array, type?: string | null) => `data:${type || imageType(u8) || 'application/octet-stream'};base64,${base64(u8)}`;

/** A file's fingerprint (SHA-256, hex), to recognise a book already on the shelf whatever its name. */
export async function fingerprint(u8: Uint8Array): Promise<string | null> {
  try {
    const buf = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, u8 as any);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
