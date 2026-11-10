// An icon from the old web app's set (./icons.ts, Lucide), drawn exactly as the web app draws it (svg.line-icon in
// public/styles.css): a 24px grid, a 1.75px line, round ends, in the text colour unless given one. Use this everywhere
// so both apps look the same.
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, type ComponentProps } from 'react';
import { SvgXml } from 'react-native-svg';

import { ICONS, type IconName } from './icons';

export type { IconName } from './icons';

/** The web app's line width for icons (svg.line-icon { stroke-width: 1.75 }). */
export const ICON_STROKE = 1.75;

export const Icon = memo(function Icon({ name, size = 24, color = 'currentColor', strokeWidth = ICON_STROKE, fill = 'none' }: { name: IconName; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fill}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
});

type IoniconName = ComponentProps<typeof Ionicons>['name'];
/** An icon by the web app's name — or, from code written before the icon set came in, by an Ionicons name. */
export type AnyIconName = IconName | IoniconName;

// The same purpose, the same icon: the Ionicons names used before, drawn as the web app's (public/app.js ICONS).
const FROM_IONICONS: Partial<Record<string, IconName>> = {
  'ellipsis-horizontal': 'more', 'create-outline': 'pencil', 'pencil-outline': 'pencil', pencil: 'pencil', 'book-outline': 'read', book: 'read',
  'bookmarks-outline': 'bookmarks', 'bookmark-outline': 'bookmark', bookmark: 'bookmark', 'people-outline': 'friends', 'trash-outline': 'trash',
  'information-circle-outline': 'info', close: 'close', 'close-outline': 'close', 'chevron-back': 'back', 'arrow-back': 'back', 'chatbubble-outline': 'message',
  'chatbubbles-outline': 'message', add: 'plus', 'add-circle-outline': 'plus', 'person-add-outline': 'personAdd', 'chatbox-ellipses-outline': 'commentaryBooks',
  'text-outline': 'serifAa', 'swap-vertical': 'sort', list: 'contents', 'list-outline': 'contents', 'hand-left-outline': 'hand', 'folder-outline': 'folder',
  refresh: 'refresh', 'refresh-outline': 'refresh', 'paper-plane-outline': 'send', 'document-text-outline': 'notes', 'images-outline': 'image', 'image-outline': 'image',
  'crop-outline': 'crop', 'chevron-forward': 'chevronRight', 'chevron-down': 'chevronDown', 'search-outline': 'search', search: 'search',
  'person-circle-outline': 'account', 'person-outline': 'account', 'language-outline': 'versions', 'globe-outline': 'versions', 'download-outline': 'arrowDown',
  'copy-outline': 'copy', 'arrow-redo-outline': 'forward', checkmark: 'check', 'library-outline': 'dictionary', 'arrow-forward-circle-outline': 'chevronRight',
  'mic-outline': 'mic', 'videocam-outline': 'video', 'document-outline': 'file', play: 'play', pause: 'pause', 'phone-portrait-outline': 'phone',
  'volume-high-outline': 'speaker', 'arrow-up': 'arrowUp', 'arrow-down': 'arrowDown', 'reorder-three-outline': 'grip', 'expand-outline': 'enlarge',
  'contract-outline': 'shrink', 'camera-reverse-outline': 'flipCamera', 'albums-outline': 'parallel', 'send-outline': 'send', 'send': 'send',
};

/** Draw an icon given either name (see AnyIconName): the web app's icon wherever there is one. */
export const AnyIcon = memo(function AnyIcon({ name, size = 24, color, strokeWidth, fill }: { name: AnyIconName; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  const own = (name in ICONS ? name : FROM_IONICONS[name]) as IconName | undefined;
  if (own) return <Icon name={own} size={size} color={color} strokeWidth={strokeWidth} fill={fill} />;
  return <Ionicons name={name as IoniconName} size={size} color={color} />;
});
