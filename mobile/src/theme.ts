import { Platform, useColorScheme } from 'react-native';

import { HIGHLIGHT } from './lib/bible';

// The web app's palette (public/styles.css :root): green-black in dark mode, pale green-white in light mode, following
// the phone's setting as the web app follows the browser's.
type Scheme = 'light' | 'dark';

const light = {
  scheme: 'light' as Scheme,
  background: '#f6faf8', // --bg
  card: '#eef3f1', // --surface-2
  surface: '#e6eeeb', // --surface
  pill: '#cde8e0', // --pill
  text: '#171d1c', // --on-bg
  muted: '#4f5a57',
  border: '#d4dedb', // --divider
  primary: '#006b58',
  onPrimary: '#ffffff',
  danger: '#ba1a1a', // --error
  onError: '#ffffff', // --on-error
  handle: '#e08a10', // selection handles
  sel: '#f5e2c3', // --sel: #f2a63b 28% over the background
  selOver: 'rgba(242, 166, 59, 0.28)', // the selection over a highlight
  flash: 'rgba(0, 107, 88, 0.25)', // a place lit up for a moment
  scrim: 'rgba(0, 0, 0, 0.35)',
  highlight: HIGHLIGHT.light,
};

const dark: typeof light = {
  scheme: 'dark',
  background: '#0f1514',
  card: '#1a201f',
  surface: '#252b2a',
  pill: '#2f4b48',
  text: '#dee4e2',
  muted: '#a9b2b0',
  border: '#2c3533',
  primary: '#8fdcc4',
  onPrimary: '#00382d',
  danger: '#ffb4ab',
  onError: '#690005',
  handle: '#f2a63b',
  sel: '#574320', // #f2a63b 32% over the background
  selOver: 'rgba(242, 166, 59, 0.32)',
  flash: 'rgba(143, 220, 196, 0.25)',
  scrim: 'rgba(0, 0, 0, 0.55)',
  highlight: HIGHLIGHT.dark,
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

/** The Bible text's typeface, as the web reader's ("Noto Serif", Georgia, serif). */
export const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", "Source Serif Pro", Georgia, serif' });
