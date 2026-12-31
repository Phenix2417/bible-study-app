// The phone app is released only on GitHub (the owner: "Only release on GitHub"): the APK and its screens are releases
// of the public repo Phenix2417/bible-study-releases (.github/workflows/apk.yml, ui.yml). This server keeps nothing of
// them; it only points there, for the Expo-built apps of before (v414's lib/newApk.ts asks /api/app/latest and opens
// /api/app/apk): the newest release's build, and a redirect to its APK.
export const RELEASES = 'Phenix2417/bible-study-releases';
const LATEST_DOWNLOAD = `https://github.com/${RELEASES}/releases/latest/download/bible-study.apk`;

export class ReleaseError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createAppRelease({ fetchImpl = fetch, now = () => Date.now() } = {}) {
  let cached = null; // { at, value }
  /** The newest release's build (its tag "build-N"), looked up at most every 5 minutes. */
  async function latest() {
    if (cached && now() - cached.at < 5 * 60000) return cached.value;
    let value = { version: null };
    try {
      const r = await fetchImpl(`https://github.com/${RELEASES}/releases/latest`, { method: 'HEAD', redirect: 'manual' });
      const build = /\/tag\/build-(\d+)$/.exec(r.headers.get('location') || '')?.[1];
      if (build) value = { version: `1.${build}.0`, build, url: '/api/app/apk', download: LATEST_DOWNLOAD };
    } catch { /* GitHub can't be reached: nothing to offer now */ }
    cached = { at: now(), value };
    return value;
  }
  const apk = () => ({ status: 302, body: 'Redirecting to GitHub', headers: { Location: LATEST_DOWNLOAD, 'Cache-Control': 'no-cache' } });
  return { latest, apk };
}
