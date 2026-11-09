// Reading files out of a zip (an EPUB is one), as public/epub.js openZip(), with fflate for the unpacking.
import { inflateSync } from 'fflate';

import { utf8 } from './bytes';

export type Zip = {
  entries: Map<string, unknown>;
  read: (name: string) => Promise<Uint8Array | null>;
  text: (name: string) => Promise<string | null>;
};

export function openZip(u8: Uint8Array): Zip {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map<string, { method: number; csize: number; off: number }>();
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    entries.set(utf8(u8.subarray(p + 46, p + 46 + nlen)), { method, csize, off });
    p += 46 + nlen + elen + clen;
  }
  const cache = new Map<string, Uint8Array>();
  async function read(name: string) {
    const e = entries.get(name);
    if (!e) return null;
    const hit = cache.get(name);
    if (hit) return hit;
    const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true);
    const data = u8.subarray(start, start + e.csize);
    if (e.method === 0) return data;
    if (e.method !== 8) throw new Error('unsupported compression');
    const out = inflateSync(data);
    if (cache.size > 40) cache.clear();
    cache.set(name, out);
    return out;
  }
  return { entries, read, text: async (name) => { const b = await read(name); return b && utf8(b); } };
}
