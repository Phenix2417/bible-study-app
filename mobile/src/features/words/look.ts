// The web app's typography and colours for the word tools and commentary (public/styles.css), so the phone app draws
// them the same: its font stacks on the web (the phone's own UI font and serif natively), the Bible dictionaries'
// colours (--mark-*), the phonetic-source badges' colours, and colour-mix() as an rgba.
import { Platform, type TextStyle } from 'react-native';

import { useColors } from '../../theme';

const web = Platform.OS === 'web';
/** body: Roboto, system-ui… (natively: the system font) */
export const UI = web ? 'Roboto, system-ui, -apple-system, "Segoe UI", sans-serif' : undefined;
/** "Noto Serif", Georgia, serif */
export const SERIF_DICT = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", Georgia, serif' });
/** The phonetic symbols: "Noto Sans", "Segoe UI", "Lucida Sans Unicode", "Arial Unicode MS", sans-serif */
export const IPA = web ? '"Noto Sans", "Segoe UI", "Lucida Sans Unicode", "Arial Unicode MS", sans-serif' : undefined;
/** Greek (and Hebrew) words: "Noto Serif", "Gentium Plus", "SBL Greek", "Times New Roman", serif */
export const GREEK = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", "Gentium Plus", "SBL Greek", "Times New Roman", serif' });
export const HEBREW = Platform.select({ ios: undefined, android: 'serif', default: '"Noto Serif Hebrew", "SBL Hebrew", "Times New Roman", serif' });
/** Theology's names in every language */
export const NAMES = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", "Gentium Plus", "SBL Greek", "Noto Serif Hebrew", "Noto Serif SC", serif' });
/** Chinese commentary text: "Noto Serif SC", "Noto Serif TC", "Songti SC", "PMingLiU", serif */
export const SERIF_SC = Platform.select({ ios: 'Songti SC', android: 'serif', default: '"Noto Serif SC", "Noto Serif TC", "Songti SC", "PMingLiU", serif' });

/** A text style: font size, line height (as a multiple, like CSS), weight, family. */
export function font(size: number, lh: number | 'normal' = 1.45, weight?: TextStyle['fontWeight'], family: string | undefined = UI): TextStyle {
  return { fontSize: size, ...(lh === 'normal' ? {} : { lineHeight: Math.round(size * lh * 100) / 100 }), ...(weight ? { fontWeight: weight } : {}), ...(family ? { fontFamily: family } : {}) };
}

/** color-mix(in srgb, <hex> pct%, transparent) */
export function alpha(hex: string, pct: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${pct / 100})`;
}
/** color-mix(in srgb, a pct%, b) for two hex colours */
export function mix(a: string, pct: number, b: string) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round((((x >> s) & 255) * pct + ((y >> s) & 255) * (100 - pct)) / 100);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

// Each source's colour (--mark-*), for its button and its entry's heading.
const MARK = {
  dark: { english: '#8fdcc4', bd: '#8fdcc4', easton: '#f2b45a', isbe: '#9cc3ff', strongs: '#f19bbf', theology: '#e5c07b', doctrine: '#8fd0e8', wiki: '#c9b4ff' },
  light: { english: '#006b58', bd: '#006b58', easton: '#9a5600', isbe: '#1d5fbf', strongs: '#a8325e', theology: '#7a5c00', doctrine: '#0b6a86', wiki: '#6a3fc1' },
};
export type MarkKey = keyof typeof MARK.dark;
export function useMark() {
  return MARK[useColors().scheme];
}

/** The phonetic's source badge colours (.ph-src[data-src]) */
export const BADGE_BG: Record<string, string> = { youdao: '#d0453b', mw: '#2b3550', freedict: '#2e8b57', wiktionary: '#3a6fb0', 'ipa-dict': '#6b5aa8', ecdict: '#6d7775' };

/** box-shadow on the web, the nearest shadow natively */
export function shadow(y: number, blur: number, opacity: number) {
  return web
    ? ({ boxShadow: `0 ${y}px ${blur}px rgba(0,0,0,${opacity})` } as object)
    : { shadowColor: '#000', shadowOpacity: opacity, shadowRadius: blur / 2, shadowOffset: { width: 0, height: y }, elevation: Math.round(blur / 2) };
}
/** The web's no-select and pointer cursor, for buttons */
export const BUTTON_WEB = web ? ({ cursor: 'pointer', userSelect: 'none' } as object) : null;
