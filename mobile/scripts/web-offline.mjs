// After `expo export --platform web --output-dir dist`: makes the web build installable and usable offline.
// Writes dist/sw.js from scripts/sw.template.js with this build's version (a hash of its files) and the list of its
// files to save on install — every JS chunk (Expo Router loads each screen's code as it's first opened, so all of
// them are saved, or a screen not opened yet wouldn't load offline), the fonts and pictures, the page itself.
// The page's <link rel="manifest">, icons and theme colour come from public/index.html (the HTML template Expo uses
// for `web.output: "single"`), the manifest and icons from public/; the app registers the worker (src/lib/pwa.web.ts).
//
//   node scripts/web-offline.mjs [dist]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(process.argv[2] || path.join(here, '..', 'dist'));
const app = JSON.parse(fs.readFileSync(path.join(here, '..', 'app.json'), 'utf8')).expo;
const base = (app.experiments?.baseUrl || '').replace(/\/+$/, '');

const SKIP = new Set(['sw.js', 'metadata.json']);
const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = path.relative(dist, full).split(path.sep).join('/');
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (!SKIP.has(rel) && !name.startsWith('.') && !name.endsWith('.map')) files.push(rel);
  }
})(dist);
if (!files.includes('index.html')) throw new Error(`No index.html in ${dist}: run expo export first.`);

const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f).update('\0').update(fs.readFileSync(path.join(dist, f)));
const template = fs.readFileSync(path.join(here, 'sw.template.js'), 'utf8');
hash.update(template);
const version = hash.digest('hex').slice(0, 10);

const urls = files.map((f) => `${base}/${f}`);
const sw = template.replace("'__VERSION__'", JSON.stringify(version)).replace('__FILES__', JSON.stringify(urls, null, 0));
fs.writeFileSync(path.join(dist, 'sw.js'), sw);

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
if (!html.includes('rel="manifest"')) console.warn('web-offline: index.html has no <link rel="manifest"> (is public/index.html there?)');
const kb = Math.round(files.reduce((s, f) => s + fs.statSync(path.join(dist, f)).size, 0) / 1024);
console.log(`web-offline: sw.js (version ${version}) saves ${files.length} files (${kb} KB) for offline use.`);
