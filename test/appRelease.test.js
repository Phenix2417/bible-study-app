// The phone app's own updates (Expo Updates protocol) and APK uploads from GitHub Actions (appRelease.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createAppRelease } from '../server/appRelease.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
function exportDir() {
  const d = tmp();
  fs.mkdirSync(path.join(d, '_expo/static/js/android'), { recursive: true });
  fs.mkdirSync(path.join(d, 'assets'));
  fs.writeFileSync(path.join(d, '_expo/static/js/android/entry-abc.hbc'), 'bundle bytes');
  fs.writeFileSync(path.join(d, 'assets/1234'), 'png bytes');
  fs.writeFileSync(path.join(d, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: '_expo/static/js/android/entry-abc.hbc', assets: [{ path: 'assets/1234', ext: 'png' }] } } }));
  fs.writeFileSync(path.join(d, 'expoConfig.json'), JSON.stringify({ name: 'Bible Study', version: '1.1.0', runtimeVersion: { policy: 'appVersion' } }));
  return d;
}
const part = (r) => {
  const text = r.body.toString('utf8');
  const name = /name="(\w+)"/.exec(text)[1];
  return { name, json: JSON.parse(text.split('\r\n\r\n')[1].split('\r\n--')[0]) };
};

test('the update manifest: the app export, as multipart, with hashes; none for another runtime or the same update', () => {
  const rel = createAppRelease({ updateDir: exportDir(), releaseDir: tmp() });
  const r = rel.manifest({ headers: { 'expo-platform': 'android', 'expo-runtime-version': '1.1.0' }, base: 'https://x.test' });
  assert.match(r.headers['Content-Type'], /^multipart\/mixed; boundary=/);
  assert.equal(r.headers['expo-protocol-version'], '1');
  const { name, json: m } = part(r);
  assert.equal(name, 'manifest');
  assert.equal(m.runtimeVersion, '1.1.0');
  assert.match(m.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.equal(m.launchAsset.hash, crypto.createHash('sha256').update('bundle bytes').digest('base64url'));
  assert.equal(m.launchAsset.fileExtension, '.bundle');
  assert.equal(m.assets[0].contentType, 'image/png');
  assert.match(m.assets[0].url, /^https:\/\/x\.test\/api\/updates\/asset\?path=assets%2F1234$/);
  assert.equal(m.extra.expoClient.name, 'Bible Study');
  assert.equal(rel.updateAsset('assets/1234').size, 9);
  assert.throws(() => rel.updateAsset('../secret'), /Not found/);
  assert.equal(part(rel.manifest({ headers: { 'expo-runtime-version': '1.0.0' }, base: '' })).json.type, 'noUpdateAvailable');
  assert.equal(part(rel.manifest({ headers: { 'expo-runtime-version': '1.1.0', 'expo-current-update-id': m.id }, base: '' })).name, 'directive');
});

test('APK uploads: only with GitHub OIDC for this repository and branch; the newest is kept and served', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }));
  const sign = (claims) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
    const c = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${h}.${c}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${c}`), privateKey).toString('base64url')}`;
  };
  const good = { iss: 'https://token.actions.githubusercontent.com', aud: 'bible-study-app', repository: 'Phenix2417/bible-study-app', ref: 'refs/heads/ccr-dcfde4de-5rfig7', exp: Date.now() / 1000 + 600 };
  const dir = tmp();
  const rel = createAppRelease({ releaseDir: dir, fetchImpl });
  const upload = (token, version, bytes = Buffer.alloc(2 * 1024 * 1024, 7)) => {
    const req = Readable.from([bytes]);
    req.headers = { authorization: `Bearer ${token}` };
    return rel.receiveApk({ req, query: new URLSearchParams({ version, build: '12' }) });
  };
  await assert.rejects(upload('nope', '1.1.0'), /Not from GitHub/);
  await assert.rejects(upload(sign({ ...good, repository: 'someone/else' }), '1.1.0'), /repository/);
  await assert.rejects(upload(sign({ ...good, exp: 1 }), '1.1.0'), /Not from GitHub/);
  await assert.rejects(upload(sign({ ...good, aud: 'other' }), '1.1.0'), /Not from GitHub/);
  assert.equal(rel.latest(), null);
  const info = await upload(sign(good), '1.1.0');
  assert.equal(info.version, '1.1.0');
  assert.equal(rel.latest().file, 'bible-study-1.1.0-12.apk');
  assert.equal(rel.apkFile().size, 2 * 1024 * 1024);
  await upload(sign(good), '1.2.0');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['bible-study-1.2.0-12.apk', 'latest.json']);
});

test("the shell's screens as a zip: the web build with version.json, no service worker", async () => {
  const web = tmp();
  fs.mkdirSync(path.join(web, '_expo'));
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html>hello');
  fs.writeFileSync(path.join(web, '_expo/app.js'), 'x'.repeat(5000));
  fs.writeFileSync(path.join(web, 'sw.js'), 'worker');
  const vf = path.join(tmp(), 'version.ts');
  fs.writeFileSync(vf, 'export const APP_VERSION = 416;');
  const rel = createAppRelease({ releaseDir: path.join(tmp(), 'r'), uiDir: web, versionFile: vf });
  const info = rel.uiInfo();
  assert.equal(info.version, 416);
  const zip = rel.uiZip().body;
  assert.equal(crypto.createHash('sha256').update(zip).digest('hex'), info.sha256);
  const out = tmp();
  fs.writeFileSync(path.join(out, 'ui.zip'), zip);
  const { execFileSync } = await import('node:child_process');
  const names = execFileSync('python3', ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("\\n".join(sorted(z.namelist())));print(z.read("_expo/app.js").decode()[:3])', path.join(out, 'ui.zip')]).toString().trim().split('\n');
  assert.deepEqual(names, ['_expo/app.js', 'index.html', 'version.json', 'xxx']);
});
