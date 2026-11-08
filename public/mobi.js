// Kindle books without copy protection (MOBI, and AZW3/KF8), read into the same shape as an EPUB: chapters of HTML
// pages and the pictures they show, so the app reads, highlights and imports them the same way.
// A MOBI file is a Palm database: record 0 says how the book is kept, the next records hold its text (compressed), and
// later ones its pictures.

export const isMobi = (u8) => u8.length > 68 && String.fromCharCode(...u8.subarray(60, 68)) === 'BOOKMOBI';

export function decodeMobi(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!isMobi(u8)) throw new Error('not a MOBI book');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const count = dv.getUint16(76);
  const offsets = Array.from({ length: count }, (_, i) => dv.getUint32(78 + i * 8));
  const record = (i) => (i >= 0 && i < count ? u8.subarray(offsets[i], i + 1 < count ? offsets[i + 1] : u8.length) : null);

  const r0 = record(0), h = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
  const compression = h.getUint16(0), textRecords = h.getUint16(8);
  if (h.getUint16(12) !== 0) throw new Error('This book is copy-protected (DRM), so it can only be read in the Kindle app.');
  const hasMobi = String.fromCharCode(...r0.subarray(16, 20)) === 'MOBI';
  const headerLength = hasMobi ? h.getUint32(20) : 0;
  const codepage = hasMobi ? h.getUint32(28) : 1252, version = hasMobi ? h.getUint32(36) : 0;
  const u32 = (o) => (hasMobi && o + 4 <= r0.length ? h.getUint32(o) : 0);
  const firstImage = u32(108), huffRecord = u32(112), huffCount = u32(116), exthFlags = u32(128);
  const trailingFlags = hasMobi && headerLength >= 0xe4 && r0.length >= 0xf4 ? h.getUint16(0xf2) : 0;
  const decoder = new TextDecoder(codepage === 65001 ? 'utf-8' : 'windows-1252');

  // What the book says about itself (EXTH records): authors, publisher, description, cover…
  const exth = new Map();
  if (hasMobi && exthFlags & 0x40) {
    const at = 16 + headerLength;
    if (String.fromCharCode(...r0.subarray(at, at + 4)) === 'EXTH') {
      let p = at + 12;
      for (let n = h.getUint32(at + 8); n > 0 && p + 8 <= r0.length; n--) {
        const type = h.getUint32(p), len = h.getUint32(p + 4);
        if (len < 8) break;
        const data = r0.subarray(p + 8, p + len);
        if (!exth.has(type)) exth.set(type, []);
        exth.get(type).push(data);
        p += len;
      }
    }
  }
  const exthText = (t) => (exth.get(t) || []).map((d) => decoder.decode(d).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const exthNum = (t) => { const d = exth.get(t)?.[0]; return d && d.length >= 4 ? new DataView(d.buffer, d.byteOffset, 4).getUint32(0) : null; };

  // The text: each record decompressed, without the extra bytes some books add at a record's end.
  const huff = compression === 17480 ? huffReader(record, huffRecord, huffCount) : null;
  if (compression !== 1 && compression !== 2 && !huff) throw new Error('This book uses a kind of compression the app can\'t read.');
  const parts = [];
  for (let i = 1; i <= textRecords && i < count; i++) {
    let data = record(i);
    data = data.subarray(0, data.length - trailing(data, trailingFlags));
    parts.push(compression === 1 ? data : compression === 2 ? palmDoc(data) : huff(data));
  }
  let raw = concat(parts);
  const textLength = h.getUint32(4);
  if (raw.length > textLength) raw = raw.subarray(0, textLength);

  const kf8 = version >= 8;
  const { list: chapters, toc } = kf8 ? splitKf8(raw, decoder) : splitMobi6(raw, decoder);

  // Pictures: the records from the first picture on, in order (a picture's number counts from 1).
  const images = new Map();
  const imageAt = (n) => {
    if (!images.has(n)) {
      const d = record(firstImage + n - 1);
      const type = d && imageType(d);
      images.set(n, type ? { bytes: d, type } : null);
    }
    return images.get(n);
  };
  const allImages = [];
  if (firstImage) for (let n = 1; firstImage + n - 1 < count && n < 2000; n++) { const im = imageAt(n); if (im) allImages.push(n); else if (n > 3 && !allImages.length) break; }
  const coverOffset = exthNum(201);
  const cover = coverOffset != null && imageAt(coverOffset + 1) ? coverOffset + 1 : null;

  const fullName = hasMobi ? decoder.decode(r0.subarray(u32(84), u32(84) + u32(88))).trim() : '';
  const langs = exthText(524);
  return {
    title: exthText(503)[0] || fullName || '',
    authors: exthText(100), publisher: exthText(101)[0] || '', description: (exthText(103)[0] || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    isbn: exthText(104)[0] || '', subjects: exthText(105), date: exthText(106)[0] || '', rights: exthText(109)[0] || '',
    lang: langs[0] || '', kf8, chapters, toc, imageAt, images: allImages, cover,
  };
}

const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

// Bytes some books append to each text record (counted from its end, as the header's flags say).
function trailing(data, flags) {
  let size = 0;
  for (let f = flags >> 1; f; f >>= 1) {
    if (f & 1) {
      let num = 0;
      const end = data.length - size;
      for (let k = Math.max(0, end - 4); k < end; k++) { const v = data[k]; if (v & 0x80) num = 0; num = (num << 7) | (v & 0x7f); }
      size += num;
    }
  }
  if (flags & 1 && data.length - size > 0) size += (data[data.length - size - 1] & 3) + 1;
  return Math.min(size, data.length);
}

// PalmDOC compression: literal bytes, short runs copied from earlier text, and " x" pairs packed in a byte.
function palmDoc(src) {
  const out = new Uint8Array(src.length * 8 + 16);
  let o = 0;
  for (let i = 0; i < src.length;) {
    const c = src[i++];
    if (c === 0 || (c >= 9 && c <= 0x7f)) out[o++] = c;
    else if (c <= 8) { for (let k = 0; k < c && i < src.length; k++) out[o++] = src[i++]; }
    else if (c >= 0xc0) { out[o++] = 32; out[o++] = c ^ 0x80; }
    else {
      const v = ((c << 8) | src[i++]) & 0x3fff, dist = v >> 3, len = (v & 7) + 3;
      for (let k = 0; k < len; k++) { out[o] = out[o - dist]; o++; }
    }
  }
  return out.subarray(0, o);
}

// Huffman + dictionary compression (HUFF/CDIC records), as Mobipocket made for the smallest files.
function huffReader(record, first, n) {
  const huff = record(first);
  if (!huff || String.fromCharCode(...huff.subarray(0, 4)) !== 'HUFF') return null;
  const hv = new DataView(huff.buffer, huff.byteOffset, huff.byteLength);
  const o1 = hv.getUint32(8), o2 = hv.getUint32(12);
  const dict1 = Array.from({ length: 256 }, (_, i) => {
    const v = hv.getUint32(o1 + i * 4), codelen = v & 0x1f;
    return { codelen, term: v & 0x80, maxcode: ((v >>> 8) + 1) * 2 ** (32 - codelen) - 1 };
  });
  const mincode = [0], maxcode = [0];
  for (let len = 1; len <= 32; len++) {
    mincode[len] = hv.getUint32(o2 + (len - 1) * 8) * 2 ** (32 - len);
    maxcode[len] = (hv.getUint32(o2 + (len - 1) * 8 + 4) + 1) * 2 ** (32 - len) - 1;
  }
  const dict = [];
  for (let r = first + 1; r < first + n; r++) {
    const c = record(r);
    if (!c || String.fromCharCode(...c.subarray(0, 4)) !== 'CDIC') continue;
    const cv = new DataView(c.buffer, c.byteOffset, c.byteLength);
    const phrases = cv.getUint32(8), bits = cv.getUint32(12);
    const m = Math.min(1 << bits, phrases - dict.length);
    for (let k = 0; k < m; k++) {
      const off = cv.getUint16(16 + k * 2), blen = cv.getUint16(16 + off);
      dict.push({ bytes: c.subarray(18 + off, 18 + off + (blen & 0x7fff)), done: !!(blen & 0x8000) });
    }
  }
  const unpack = (data) => {
    const d = new Uint8Array(data.length + 8); d.set(data);
    const dv = new DataView(d.buffer);
    let bitsleft = data.length * 8, pos = 0, n = 32;
    let hi = dv.getUint32(0), lo = dv.getUint32(4);
    const out = [];
    for (;;) {
      if (n <= 0) { pos += 4; hi = dv.getUint32(pos); lo = dv.getUint32(pos + 4); n += 32; }
      const code = n >= 32 ? hi : ((hi << (32 - n)) | (lo >>> n)) >>> 0;
      let { codelen, term, maxcode: max } = dict1[code >>> 24];
      if (!term) { while (codelen < 32 && code < mincode[codelen]) codelen++; max = maxcode[codelen]; }
      n -= codelen; bitsleft -= codelen;
      if (bitsleft < 0) break;
      const r = Math.floor((max - code) / 2 ** (32 - codelen));
      const entry = dict[r];
      if (!entry) break;
      if (!entry.done) { entry.done = true; entry.bytes = unpack(entry.bytes); }
      out.push(entry.bytes);
    }
    return concat(out);
  };
  return unpack;
}

function imageType(d) {
  if (d[0] === 0xff && d[1] === 0xd8) return 'image/jpeg';
  if (d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47) return 'image/png';
  if (d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46) return 'image/gif';
  return null;
}

// A MOBI book's text is one HTML stream: chapters part at its page breaks; links point at byte positions ("filepos"),
// which become anchors; pictures are numbered ("recindex").
function splitMobi6(raw, decoder) {
  const head = decoder.decode(raw);
  const targets = new Set();
  for (const m of head.matchAll(/filepos\s*=\s*["']?0*(\d+)/gi)) targets.add(Number(m[1]));
  // Anchors go in at those byte positions (before the text is read as characters).
  const marks = [...targets].filter((p) => p < raw.length).sort((a, b) => a - b);
  const pieces = [];
  let last = 0;
  for (const p of marks) { pieces.push(raw.subarray(last, p), new TextEncoder().encode(`<a id="fp${p}"></a>`)); last = p; }
  pieces.push(raw.subarray(last));
  let text = decoder.decode(concat(pieces));
  text = text.replace(/<a\b([^>]*?)\bfilepos\s*=\s*["']?0*(\d+)["']?/gi, '<a$1 href="#fp$2"')
    .replace(/<img\b([^>]*?)\brecindex\s*=\s*["']?0*(\d+)["']?/gi, '<img$1 src="img/$2"');
  const guideToc = /<reference\b[^>]*type\s*=\s*["']?toc["']?[^>]*href="#fp(\d+)"/i.exec(text) || /<reference\b[^>]*href="#fp(\d+)"[^>]*type\s*=\s*["']?toc/i.exec(text);
  text = text.replace(/<guide\b[\s\S]*?<\/guide>/gi, '');
  return toChapters(text.split(/<mbp:pagebreak\s*\/?>/i), guideToc ? `fp${guideToc[1]}` : null);
}

// A KF8 (AZW3) book: its first "flow" holds the pages, one HTML file after another; pictures are "kindle:embed".
function splitKf8(raw, decoder) {
  let text = decoder.decode(raw);
  text = text.replace(/(["'])kindle:embed:([0-9A-Va-v]{4})(\?[^"']*)?\1/g, (_, q, n) => `${q}img/${parseInt(n, 32)}${q}`);
  // Each page is its own HTML document; anything after the last one (style sheets, other flows) isn't text.
  const pages = text.split(/(?=<\?xml\b|<html\b)/i).filter((p) => /<body\b/i.test(p));
  return toChapters(pages, null);
}

function toChapters(pages, tocAnchor) {
  const out = [];
  const anchorAt = new Map();
  let pending = [];
  for (const page of pages) {
    const body = /<body\b[^>]*>([\s\S]*?)(<\/body>|$)/i.exec(page)?.[1] ?? page;
    const ids = [...body.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
    const hasContent = body.replace(/<[^>]*>/g, '').trim() || /<img\b/i.test(body);
    if (!hasContent) { pending.push(...ids); continue; } // (an empty page: its anchors go with the next one)
    const i = out.length;
    for (const id of [...pending, ...ids]) anchorAt.set(id, i);
    pending = [];
    out.push(body);
  }
  if (!out.length) out.push('');
  const href = (i) => `mobi/c${i}.html`;
  const chapters = out.map((body, i) => ({
    href: href(i),
    html: `<html><body>${body.replace(/href\s*=\s*"#([^"]+)"/g, (m, id) => (anchorAt.has(id) ? `href="c${anchorAt.get(id)}.html#${id}"` : m))}</body></html>`,
  }));
  // The book's own contents page (MOBI books link one in their guide): its links, in order.
  const toc = [];
  if (tocAnchor && anchorAt.has(tocAnchor)) {
    const page = chapters[anchorAt.get(tocAnchor)].html;
    for (const m of page.matchAll(/<a\b[^>]*href="c(\d+)\.html#([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const label = m[3].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (label && Number(m[1]) !== anchorAt.get(tocAnchor)) toc.push({ label, file: href(Number(m[1])), anchor: m[2], depth: 0, chapter: Number(m[1]) });
    }
  }
  // Without one: each chapter by its first heading.
  if (!toc.length) {
    chapters.forEach((c, i) => {
      const m = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(c.html);
      const label = m?.[1].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (label) toc.push({ label: label.slice(0, 120), file: c.href, anchor: '', depth: 0, chapter: i });
    });
  }
  return { list: chapters, toc };
}
