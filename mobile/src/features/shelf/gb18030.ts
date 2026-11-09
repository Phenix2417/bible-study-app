// A GB18030 (and so GBK / GB2312) decoder for phones, whose TextDecoder knows only UTF-8: most older Chinese .txt
// books are in it. The tables (gb18030Table.ts, ~74 KB) are made from Node's own decoder by
// scripts/gen-gb18030.mjs; this follows the WHATWG Encoding Standard's gb18030 decoder.
import { RANGES, TWO } from './gb18030Table';

function fourByte(idx: number): number {
  if (idx < 39420) {
    // (the last run starting at or before it)
    let lo = 0, hi = RANGES.length / 2 - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (RANGES[mid * 2] <= idx) lo = mid; else hi = mid - 1; }
    return RANGES[lo * 2 + 1] + (idx - RANGES[lo * 2]);
  }
  const sup = idx - 189000; // (0x90308130 and on: U+10000 and on)
  return sup >= 0 && sup <= 0xfffff ? 0x10000 + sup : 0xfffd;
}

export function decodeGb18030(u8: Uint8Array): string {
  const parts: string[] = [];
  let chunk: number[] = [];
  const push = (cp: number) => {
    if (cp > 0xffff) { cp -= 0x10000; chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); } else chunk.push(cp);
    if (chunk.length > 8000) { parts.push(String.fromCharCode(...chunk)); chunk = []; }
  };
  for (let i = 0; i < u8.length; ) {
    const b = u8[i];
    if (b < 0x80) { push(b); i++; continue; }
    if (b === 0x80) { push(0x20ac); i++; continue; }
    if (b === 0xff || i + 1 >= u8.length) { push(0xfffd); i++; continue; }
    const b2 = u8[i + 1];
    if (b2 >= 0x30 && b2 <= 0x39) {
      const b3 = u8[i + 2], b4 = u8[i + 3];
      if (i + 3 < u8.length && b3 >= 0x81 && b3 <= 0xfe && b4 >= 0x30 && b4 <= 0x39) {
        push(fourByte(((b - 0x81) * 10 + (b2 - 0x30)) * 1260 + (b3 - 0x81) * 10 + (b4 - 0x30)));
        i += 4;
      } else { push(0xfffd); i++; }
      continue;
    }
    if (b2 >= 0x40 && b2 <= 0xfe && b2 !== 0x7f) {
      push(TWO.charCodeAt((b - 0x81) * 190 + b2 - 0x40 - (b2 > 0x7f ? 1 : 0)));
      i += 2;
      continue;
    }
    push(0xfffd);
    i++;
  }
  parts.push(String.fromCharCode(...chunk));
  return parts.join('');
}
