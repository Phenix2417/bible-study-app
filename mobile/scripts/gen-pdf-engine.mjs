// Makes src/features/shelf/pdfEngineSource.ts from pdfEngine.js: the same code as text, for the phone's WebView (which
// gets it inline in its page; Hermes can't give a function's source). `--check`: fail if it's out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/features/shelf');
const src = readFileSync(join(dir, 'pdfEngine.js'), 'utf8').replace(/^export (async )?function /gm, (_m, a) => `${a || ''}function `);
const out = `// Made by scripts/gen-pdf-engine.mjs from pdfEngine.js (npm run gen:pdf) — don't edit by hand.\nexport default ${JSON.stringify(src)};\n`;
const file = join(dir, 'pdfEngineSource.ts');
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(file, 'utf8'); } catch { /* missing */ }
  if (now !== out) { console.error('pdfEngineSource.ts is out of date: run `npm run gen:pdf` in mobile/'); process.exit(1); }
} else writeFileSync(file, out);
