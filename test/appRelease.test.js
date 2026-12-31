// The phone app is released on GitHub only; the server just points to the newest release (appRelease.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppRelease } from '../server/appRelease.js';

test('latest: the build of the newest GitHub release; the APK address redirects there', async () => {
  let asked = 0;
  const fetchImpl = async () => { asked++; return new Response(null, { status: 302, headers: { location: 'https://github.com/Phenix2417/bible-study-releases/releases/tag/build-7' } }); };
  const rel = createAppRelease({ fetchImpl });
  assert.deepEqual(await rel.latest(), { version: '1.7.0', build: '7', url: '/api/app/apk', download: 'https://github.com/Phenix2417/bible-study-releases/releases/latest/download/bible-study.apk' });
  await rel.latest();
  assert.equal(asked, 1); // (looked up at most every 5 minutes)
  assert.equal(rel.apk().status, 302);
  assert.match(rel.apk().headers.Location, /releases\/latest\/download\/bible-study\.apk$/);
  const none = createAppRelease({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(await none.latest(), { version: null });
});
