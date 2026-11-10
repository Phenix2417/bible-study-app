// An icon from the old web app's set (./icons.ts, Lucide), drawn exactly as the web app draws it: a 24px grid, 2px
// line, round ends, in the text colour unless given one. Use this everywhere so both apps look the same.
import { memo } from 'react';
import { SvgXml } from 'react-native-svg';

import { ICONS, type IconName } from './icons';

export type { IconName } from './icons';

export const Icon = memo(function Icon({ name, size = 24, color = 'currentColor', strokeWidth = 2 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
});
