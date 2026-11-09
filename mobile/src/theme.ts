import { useColorScheme } from 'react-native';

import { HIGHLIGHT } from './lib/bible';

// The web app's palette (public/styles.css): green-black in dark mode, pale green-white in light mode.
type Scheme = 'light' | 'dark';

const light = {
  scheme: 'light' as Scheme,
  background: '#f6faf8',
  card: '#eef3f1',
  surface: '#e6eeeb',
  text: '#171d1c',
  muted: '#4f5a57',
  border: '#d5dfdb',
  primary: '#006b58',
  onPrimary: '#ffffff',
  danger: '#b3261e',
  highlight: HIGHLIGHT.light,
};

const dark: typeof light = {
  scheme: 'dark',
  background: '#0f1514',
  card: '#1a201f',
  surface: '#252b2a',
  text: '#dee4e2',
  muted: '#a9b2b0',
  border: '#2c3533',
  primary: '#8fdcc4',
  onPrimary: '#00382d',
  danger: '#f2b8b5',
  highlight: HIGHLIGHT.dark,
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
