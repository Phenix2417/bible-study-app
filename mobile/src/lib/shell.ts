// The Android app is a small shell (shell/ in the repo) that shows this web app in a WebView, with the web app's files
// kept on the phone and updated from GitHub (as the owner's android-hmi app). It names itself in the user agent and
// gives the page a bridge (window.BibleStudyShell).
type Bridge = {
  /** The shell's build (its versionCode) and the screens' version in use. */
  build(): number;
  uiVersion(): number;
  /** Look for new screens and a new APK now. */
  checkUpdates(): void;
  /** The bars' colours, as the page's theme (light or dark). */
  setBars(top: string, bottom: string, dark: boolean): void;
};
export const inShell = typeof navigator !== 'undefined' && /BibleStudyShell\//.test(navigator.userAgent);
export const shell = (): Bridge | null => (inShell && typeof window !== 'undefined' ? ((window as any).BibleStudyShell as Bridge) || null : null);
