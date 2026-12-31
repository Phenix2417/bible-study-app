// The phone app, without Expo's services (the owner: "No more on expo, just release on GitHub"):
//
// - **Over-the-air updates** come from this server: it speaks the Expo Updates protocol (v1) that the app's
//   expo-updates library asks with (app.json `updates.url` = <server>/api/updates/manifest). The update is the app's
//   Android export, made by Railway's build next to the web build (`mobile/dist-android`: metadata.json, the bundle and
//   assets, expoConfig.json from `expo config --type public`). An app whose native part (runtime version) differs gets
//   "no update".
// - **The APK** is built by GitHub Actions (.github/workflows/apk.yml), published as a GitHub release, and sent here
//   (POST /api/app/apk), so anyone can download it from GET /api/app/apk (the repository is private, so its release
//   files need a GitHub sign-in). The upload proves it comes from that workflow with GitHub's OIDC token (no secret).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const REPO = 'Phenix2417/bible-study-app';
const BRANCH = 'refs/heads/ccr-dcfde4de-5rfig7';
const AUDIENCE = 'bible-study-app';
const ISSUER = 'https://token.actions.githubusercontent.com';
const MAX_APK = 400 * 1024 * 1024;

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', json: 'application/json', mp3: 'audio/mpeg',
  wav: 'audio/wav', mp4: 'video/mp4', html: 'text/html', txt: 'text/plain', js: 'application/javascript',
};

export class ReleaseError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const sha = (buf, alg, enc) => crypto.createHash(alg).update(buf).digest(enc);
const uuidOf = (hex) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

// A zip of a folder (deflated), for the Android shell's screens: no library needed.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zipFolder(dir, skip = () => false) {
  const files = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip(r)) continue;
      if (e.isDirectory()) walk(r); else if (e.isFile()) files.push(r);
    }
  };
  walk('');
  const parts = [], central = [];
  let offset = 0;
  for (const name of files.sort()) {
    const data = fs.readFileSync(path.join(dir, name)), packed = zlib.deflateRawSync(data, { level: 9 }), nameBuf = Buffer.from(name, 'utf8'), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(0x0800, 8); head.writeUInt16LE(8, 10);
    head.writeUInt32LE(0, 12); head.writeUInt32LE(crc, 16); head.writeUInt32LE(packed.length, 20); head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    parts.push(local, nameBuf, packed);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

export function createAppRelease({ updateDir, releaseDir, uiDir = null, versionFile = null, fetchImpl = fetch, now = () => Date.now() } = {}) {
  /* ---------- The Android shell's screens (a copy of what GitHub's ui release has: the web build) ---------- */
  let uiCache = null; // { stamp, version, zip, sha256 }
  function ui() {
    if (!uiDir) throw new ReleaseError(404, 'Not found');
    let st;
    try { st = fs.statSync(path.join(uiDir, 'index.html')); } catch { throw new ReleaseError(404, 'No web build'); }
    if (uiCache?.stamp === st.mtimeMs) return uiCache;
    const version = Number(/APP_VERSION = (\d+)/.exec(versionFile ? fs.readFileSync(versionFile, 'utf8') : '')?.[1] || 0);
    const tmp = fs.mkdtempSync(path.join(releaseDir || uiDir, '..', '.ui-'));
    let zip;
    try {
      fs.cpSync(uiDir, tmp, { recursive: true, filter: (src) => !/[\\/]sw(-[^\\/]*)?\.js$/.test(src) });
      fs.writeFileSync(path.join(tmp, 'version.json'), JSON.stringify({ version }));
      zip = zipFolder(tmp);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    uiCache = { stamp: st.mtimeMs, version, zip, sha256: sha(zip, 'sha256', 'hex') };
    return uiCache;
  }
  const uiInfo = () => { const u = ui(); return { version: u.version, sha256: u.sha256, size: u.zip.length }; };
  const uiZip = () => ({ status: 200, body: ui().zip, headers: { 'Content-Type': 'application/zip', 'Cache-Control': 'no-cache' } });

  /* ---------- Over-the-air updates ---------- */
  let cached = null; // { stamp, update }
  function readUpdate() {
    if (!updateDir) return null;
    const metaFile = path.join(updateDir, 'metadata.json');
    let st;
    try { st = fs.statSync(metaFile); } catch { return null; }
    if (cached && cached.stamp === st.mtimeMs) return cached.update;
    const metaBuf = fs.readFileSync(metaFile);
    const meta = JSON.parse(metaBuf.toString('utf8'));
    const android = meta.fileMetadata?.android;
    if (!android?.bundle) return null;
    let expoConfig = {};
    try { expoConfig = JSON.parse(fs.readFileSync(path.join(updateDir, 'expoConfig.json'), 'utf8')); } catch { /* none */ }
    const rv = expoConfig.runtimeVersion;
    const runtimeVersion = typeof rv === 'string' ? rv : String(expoConfig.version || '');
    const asset = (rel, ext, launch) => {
      const buf = fs.readFileSync(path.join(updateDir, rel));
      return {
        hash: sha(buf, 'sha256', 'base64url'),
        key: sha(buf, 'md5', 'hex'),
        fileExtension: launch ? '.bundle' : `.${ext}`,
        contentType: launch ? 'application/javascript' : MIME[ext] || 'application/octet-stream',
        path: rel,
      };
    };
    const update = {
      id: uuidOf(sha(metaBuf, 'sha256', 'hex')),
      createdAt: new Date(st.mtimeMs).toISOString(),
      runtimeVersion,
      launchAsset: asset(android.bundle, null, true),
      assets: (android.assets || []).map((a) => asset(a.path, a.ext, false)),
      expoConfig,
    };
    cached = { stamp: st.mtimeMs, update };
    return update;
  }

  function multipart(name, json) {
    const boundary = `exup-${crypto.randomBytes(12).toString('hex')}`;
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${JSON.stringify(json)}\r\n--${boundary}--\r\n`;
    return {
      status: 200,
      body: Buffer.from(body),
      headers: {
        'Content-Type': `multipart/mixed; boundary=${boundary}`,
        'expo-protocol-version': '1',
        'expo-sfv-version': '0',
        'Cache-Control': 'private, max-age=0',
      },
    };
  }

  /** GET /api/updates/manifest — what expo-updates asks for. */
  function manifest({ headers, base }) {
    const platform = headers['expo-platform'];
    const runtime = headers['expo-runtime-version'];
    if (platform && platform !== 'android') throw new ReleaseError(400, 'Only Android updates are published');
    const u = readUpdate();
    if (!u || (runtime && runtime !== u.runtimeVersion) || headers['expo-current-update-id'] === u.id) {
      return multipart('directive', { type: 'noUpdateAvailable' });
    }
    const url = (a) => `${base}/api/updates/asset?path=${encodeURIComponent(a.path)}`;
    const out = ({ path: p, ...a }) => ({ ...a, url: url({ path: p }) });
    return multipart('manifest', {
      id: u.id,
      createdAt: u.createdAt,
      runtimeVersion: u.runtimeVersion,
      launchAsset: out(u.launchAsset),
      assets: u.assets.map(out),
      metadata: {},
      extra: { expoClient: u.expoConfig },
    });
  }

  /** GET /api/updates/asset?path= — a file of the update. */
  function updateAsset(rel) {
    const u = readUpdate();
    const a = u && [u.launchAsset, ...u.assets].find((x) => x.path === rel);
    if (!a) throw new ReleaseError(404, 'Not found');
    const file = path.join(updateDir, a.path);
    return { file, size: fs.statSync(file).size, headers: { 'Content-Type': a.contentType, 'Cache-Control': 'public, max-age=31536000, immutable' } };
  }

  /* ---------- The APK ---------- */
  const infoFile = () => path.join(releaseDir, 'latest.json');
  function latest() {
    try { return JSON.parse(fs.readFileSync(infoFile(), 'utf8')); } catch { return null; }
  }
  function apkFile() {
    const info = latest();
    if (!info) throw new ReleaseError(404, 'No app has been released yet');
    const file = path.join(releaseDir, info.file);
    return {
      file,
      size: fs.statSync(file).size,
      ranges: true,
      headers: {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': `attachment; filename="bible-study-${info.version}.apk"`,
        'Cache-Control': 'no-cache',
      },
    };
  }

  // GitHub's OIDC token for a run of this repository's main branch.
  let jwks = null;
  async function keyFor(kid) {
    for (let fresh = 0; fresh < 2; fresh++) {
      if (!jwks || fresh) {
        const r = await fetchImpl(`${ISSUER}/.well-known/jwks`);
        if (!r.ok) throw new ReleaseError(503, "Couldn't reach GitHub to check the upload");
        jwks = (await r.json()).keys || [];
      }
      const k = jwks.find((x) => x.kid === kid);
      if (k) return crypto.createPublicKey({ key: k, format: 'jwk' });
    }
    throw new ReleaseError(401, 'Unknown signing key');
  }
  async function verifyGithub(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) throw new ReleaseError(401, 'Not from GitHub Actions');
    let head, claims;
    try {
      head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch { throw new ReleaseError(401, 'Not from GitHub Actions'); }
    if (head.alg !== 'RS256') throw new ReleaseError(401, 'Not from GitHub Actions');
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), await keyFor(head.kid), Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new ReleaseError(401, 'Not from GitHub Actions');
    const t = now() / 1000;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== ISSUER || !aud.includes(AUDIENCE) || !(claims.exp > t) || (claims.nbf && claims.nbf > t + 60)) throw new ReleaseError(401, 'Not from GitHub Actions');
    if (claims.repository !== REPO || claims.ref !== BRANCH) throw new ReleaseError(403, 'Not from this app’s repository');
    return claims;
  }

  /** POST /api/app/apk?version=&build= — the workflow's upload (the APK's bytes as the body). */
  async function receiveApk({ req, query }) {
    const auth = String(req.headers.authorization || '');
    await verifyGithub(auth.startsWith('Bearer ') ? auth.slice(7) : '');
    const version = String(query.get('version') || '').trim();
    const build = String(query.get('build') || '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new ReleaseError(400, 'A version like 1.1.0 is needed');
    fs.mkdirSync(releaseDir, { recursive: true });
    const name = `bible-study-${version}${/^\d{1,9}$/.test(build) ? `-${build}` : ''}.apk`;
    const tmp = path.join(releaseDir, `${name}.part`);
    const hash = crypto.createHash('sha256');
    let size = 0;
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(tmp);
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_APK) { req.destroy(); out.destroy(); reject(new ReleaseError(413, 'Too large')); return; }
        hash.update(c);
        if (!out.write(c)) { req.pause(); out.once('drain', () => req.resume()); }
      });
      req.on('end', () => out.end(resolve));
      req.on('error', reject);
      out.on('error', reject);
    }).catch((e) => { fs.rmSync(tmp, { force: true }); throw e; });
    if (size < 1024 * 1024) { fs.rmSync(tmp, { force: true }); throw new ReleaseError(400, 'That is not an APK'); }
    fs.renameSync(tmp, path.join(releaseDir, name));
    const info = { version, build: build || null, file: name, size, sha256: hash.digest('hex'), at: new Date(now()).toISOString() };
    // (only the newest is kept)
    const before = latest();
    fs.writeFileSync(infoFile(), JSON.stringify(info));
    if (before?.file && before.file !== name) fs.rmSync(path.join(releaseDir, before.file), { force: true });
    return info;
  }

  return { manifest, updateAsset, latest, apkFile, receiveApk, verifyGithub, uiInfo, uiZip };
}
