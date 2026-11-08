// Makes a small MOBI book for the tests (a Palm database of PalmDOC-compressed HTML, a picture and the book's details),
// from placeholder text: no real book is needed.

const enc = new TextEncoder();
const u16 = (n) => [(n >> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

// A 1×1 PNG (the cover).
export const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

// PalmDOC compression (the copies from earlier text, " x" pairs, literal runs), so the reader's decompression is tested.
export function palmDocCompress(src) {
  const out = [];
  for (let i = 0; i < src.length;) {
    let best = 0, dist = 0;
    for (let d = 1; d <= Math.min(i, 2047); d++) {
      let l = 0;
      while (l < 10 && i + l < src.length && src[i + l] === src[i + l - d]) l++;
      if (l > best) { best = l; dist = d; }
    }
    if (best >= 3) { const v = 0x8000 | (dist << 3) | (best - 3); out.push(v >> 8, v & 255); i += best; continue; }
    const c = src[i];
    if (c === 32 && i + 1 < src.length && src[i + 1] >= 0x40 && src[i + 1] <= 0x7f) { out.push(src[i + 1] ^ 0x80); i += 2; continue; }
    if (c === 0 || (c >= 9 && c <= 0x7f)) { out.push(c); i++; continue; }
    let n = 1; while (n < 8 && i + n < src.length && !(src[i + n] === 0 || (src[i + n] >= 9 && src[i + n] <= 0x7f))) n++;
    out.push(n, ...src.subarray(i, i + n)); i += n;
  }
  return Uint8Array.from(out);
}

export function makeMobi({ title = 'Test Kindle Book', author = 'A. Writer', publisher = 'Test Press', chapters = [
  { heading: 'Chapter One', paras: ['The first placeholder paragraph of the first chapter, long enough to read.', 'A second paragraph here.'] },
  { heading: 'Chapter Two', paras: ['The second chapter begins with this placeholder paragraph.', 'And it goes on a little.'] },
] } = {}) {
  // The text, with each filepos written at a fixed width so the byte positions can be filled in afterwards.
  const FP = (k) => `filepos=@@${k}@@`;
  let html = `<html><head><guide><reference type="toc" title="Contents" ${FP('toc')} /></guide></head><body>`;
  html += `<p>Contents</p>${chapters.map((c, i) => `<p><a ${FP(`c${i}`)}>${c.heading}</a></p>`).join('')}<mbp:pagebreak/>`;
  const marks = {};
  html = html.replace(/<p>Contents/, '\u0000toc<p>Contents');
  chapters.forEach((c, i) => {
    html += `\u0000c${i}<h1>${c.heading}</h1>${c.paras.map((p) => `<p>${p}</p>`).join('')}${i === 0 ? '<p><img recindex="00001" /></p>' : ''}${i < chapters.length - 1 ? '<mbp:pagebreak/>' : ''}`;
  });
  html += '</body></html>';
  // Byte positions of the marks (the marks themselves removed), then the filepos values written in at width 10.
  const pad = (n) => String(n).padStart(10, '0');
  let probe = html.replace(/@@\w+@@/g, '0000000000');
  let out = '';
  for (const piece of probe.split(/(\u0000\w+)/)) {
    if (piece.startsWith('\u0000')) marks[piece.slice(1)] = enc.encode(out).length;
    else out += piece;
  }
  let k = 0;
  const names = [...html.matchAll(/@@(\w+)@@/g)].map((m) => m[1]);
  const text = enc.encode(out.replace(/filepos=0000000000/g, () => `filepos=${pad(marks[names[k++]])}`));

  const size = 4096, textRecords = [];
  for (let i = 0; i < text.length; i += size) textRecords.push(palmDocCompress(text.subarray(i, i + size)));
  const exth = [[100, author], [101, publisher], [503, title], [201, null]].map(([type, v]) => {
    const data = v === null ? Uint8Array.from(u32(0)) : enc.encode(v);
    return Uint8Array.from([...u32(type), ...u32(data.length + 8), ...data]);
  });
  const exthBlock = concat([Uint8Array.from([...enc.encode('EXTH'), ...u32(12 + exth.reduce((n, e) => n + e.length, 0)), ...u32(exth.length)]), ...exth]);
  const fullName = enc.encode(title);
  const mobiLength = 232, firstImage = 1 + textRecords.length;
  const head = new Uint8Array(16 + mobiLength);
  head.set([...u16(2), 0, 0, ...u32(text.length), ...u16(textRecords.length), ...u16(size), ...u16(0), 0, 0], 0);
  head.set([...enc.encode('MOBI'), ...u32(mobiLength), ...u32(2), ...u32(65001), ...u32(1), ...u32(6)], 16);
  const at = (off, bytes) => head.set(bytes, off);
  at(80, u32(firstImage + 1)); // first non-book record
  at(84, u32(16 + mobiLength + exthBlock.length)); at(88, u32(fullName.length));
  at(108, u32(firstImage)); at(128, u32(0x40));
  const rec0 = concat([head, exthBlock, fullName, new Uint8Array(4)]);
  const records = [rec0, ...textRecords, PNG];

  const pdb = new Uint8Array(78);
  pdb.set(enc.encode(title.slice(0, 31)), 0);
  pdb.set(enc.encode('BOOKMOBI'), 60);
  pdb.set(u16(records.length), 76);
  let offset = 78 + records.length * 8 + 2;
  const list = records.map((r, i) => { const e = Uint8Array.from([...u32(offset), 0, ...[(i >> 16) & 255, (i >> 8) & 255, i & 255]]); offset += r.length; return e; });
  return concat([pdb, ...list, new Uint8Array(2), ...records]);
}
