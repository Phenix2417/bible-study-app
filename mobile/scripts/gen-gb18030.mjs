// Makes src/features/shelf/gb18030Table.ts: what phones need to read Chinese GB18030/GBK .txt books (Hermes's
// TextDecoder knows only UTF-8). Made from Node's own GB18030 decoder (ICU), once:
//   TWO: every two-byte code (lead 0x81–0xFE, trail 0x40–0xFE but 0x7F) as one string, 126 × 190 characters;
//   RANGES: the four-byte codes for the rest of the BMP, as runs [first four-byte index, first code point] — each run
//   counts up together (as the standard's own table does). Codes from 0x90308130 are U+10000 on, in order.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dec = new TextDecoder('gb18030');
let two = '';
for (let lead = 0x81; lead <= 0xfe; lead++) {
  for (let trail = 0x40; trail <= 0xfe; trail++) {
    if (trail === 0x7f) continue;
    const s = dec.decode(new Uint8Array([lead, trail]));
    two += [...s].length === 1 ? s : '�';
  }
}
// Four-byte index: ((b1-0x81)*10 + (b2-0x30))*126*10 + (b3-0x81)*10 + (b4-0x30).
const ranges = [];
let prev = null;
for (let idx = 0; idx < 39420; idx++) {
  const b4 = idx % 10, b3 = Math.floor(idx / 10) % 126, b2 = Math.floor(idx / 1260) % 10, b1 = Math.floor(idx / 12600);
  const s = dec.decode(new Uint8Array([0x81 + b1, 0x30 + b2, 0x81 + b3, 0x30 + b4]));
  const cp = s.codePointAt(0);
  if (prev && cp === prev[1] + (idx - prev[0])) continue;
  prev = [idx, cp];
  ranges.push(prev);
}
const out = `// Made by scripts/gen-gb18030.mjs (Node's GB18030 decoder) — don't edit by hand.
/** Two-byte codes: lead 0x81–0xFE × trail 0x40–0xFE (but 0x7F), 190 to a lead. */
export const TWO = ${JSON.stringify(two)};
/** Four-byte codes below U+10000: runs of [four-byte index, first code point]. */
export const RANGES: number[] = ${JSON.stringify(ranges.flat())};
`;
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/features/shelf/gb18030Table.ts'), out);
console.log(`two-byte: ${[...two].length}, ranges: ${ranges.length}, ${out.length} chars`);
