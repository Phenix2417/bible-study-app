// Chat's look, as the old web app draws it (public/styles.css): its text (Roboto / the system font, line height 1.45),
// buttons (.text-btn, .filled-btn, .tonal-btn), fields (.field), round avatars (.avatar), the ⋯ button (.more-btn) and
// the title bar of a page you go into (.title-bar). Sizes are the web app's CSS pixels, the same on phones.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, TextInput, View, type ViewInstance, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SvgXml } from 'react-native-svg';

import { Icon as LineIcon, type IconName } from '../../components/Icon';
import { ICONS } from '../../components/icons';
import { useScreenBack } from '../../lib/back';
import { t } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { avatarColor } from './format';

/** body { font: 16px/1.45 Roboto, system-ui, … } — on phones, the system font (as the web app in their browser). */
export const FONT = Platform.select({ web: 'Roboto, system-ui, -apple-system, "Segoe UI", sans-serif', default: undefined });
export const LH = 1.45;
/** The browser's own placeholder grey (the web app doesn't set one). */
export const PLACEHOLDER = '#757575';

export type { IconName };
/** An icon as the web app draws it (svg.line-icon: a 1.75 line). */
export function Icon(p: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  return <LineIcon strokeWidth={1.75} {...p} />;
}

/** An icon filled in its colour (the play / pause of voice messages and the mini player). */
export function FilledIcon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}" stroke="${color}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}

/** Text as the web app's: its font, and line height 1.45 of its size unless given. */
export function T({ style, ...p }: TextProps) {
  const s = (StyleSheet.flatten(style) || {}) as TextStyle;
  const size = s.fontSize ?? 16;
  return <Text {...p} style={[{ fontFamily: FONT, fontSize: 16 }, style, s.lineHeight == null ? { lineHeight: size * LH } : null]} />;
}

type BtnProps = { label: string; onPress?: () => void; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; testID?: string };

/** .text-btn: the primary colour, no background (a tint while pressed). */
export function TextBtn({ label, onPress, disabled, danger, small, style, testID }: BtnProps & { danger?: boolean; small?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.textBtn, small && styles.smallText, pressed && { backgroundColor: c.scheme === 'dark' ? 'rgba(143,220,196,0.14)' : 'rgba(0,107,88,0.14)' }, disabled && { opacity: 0.5 }, style]}>
      <T style={[styles.textBtnLabel, small && { fontSize: 15 }, { color: danger ? c.danger : c.primary }]}>{label}</T>
    </Pressable>
  );
}

/** .filled-btn (and .small-btn, .danger-btn). */
export function FilledBtn({ label, onPress, disabled, icon, danger, small, style, testID }: BtnProps & { danger?: boolean; small?: boolean }) {
  const c = useColors();
  const fg = danger ? (c.scheme === 'dark' ? '#690005' : '#ffffff') : c.onPrimary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.filled, small && styles.small, { backgroundColor: danger ? c.danger : c.primary }, pressed && { opacity: 0.9 }, style]}>
      {icon ? <Icon name={icon} size={22} color={fg} /> : null}
      <T style={[styles.btnLabel, small && { fontSize: 14 }, { color: fg }]}>{label}</T>
    </Pressable>
  );
}

/** .tonal-btn: on the pill colour. */
export function TonalBtn({ label, onPress, disabled, icon, style, testID }: BtnProps) {
  const c = useColors();
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.filled, { backgroundColor: c.pill }, pressed && { opacity: 0.9 }, style]}>
      {icon ? <Icon name={icon} size={22} color={c.text} /> : null}
      <T style={[styles.btnLabel, { color: c.text }]}>{label}</T>
    </Pressable>
  );
}

/** .field: a label over a box to type in. */
export const Field = forwardRef<any, TextInputProps & { label?: string }>(function Field({ label, style, onFocus, onBlur, autoFocus, ...p }, ref) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const input = useRef<any>(null);
  useImperativeHandle(ref, () => input.current, []);
  // On phones a box focused the moment it appears, in a sheet that's just opening (a Modal), kept the sheet from
  // showing on Android (the owner: Moments' camera and comment buttons did nothing). So it's focused once the sheet is up.
  useEffect(() => {
    if (!autoFocus) return;
    const id = setTimeout(() => input.current?.focus(), Platform.OS === 'web' ? 0 : 350);
    return () => clearTimeout(id);
  }, []);
  return (
    <View style={styles.field}>
      {label ? <T style={[styles.fieldLabel, { color: c.muted }]}>{label}</T> : null}
      <TextInput
        ref={input}
        placeholderTextColor={PLACEHOLDER}
        onFocus={(e) => (setFocused(true), onFocus?.(e))}
        onBlur={(e) => (setFocused(false), onBlur?.(e))}
        {...p}
        style={[styles.input, { color: c.text, backgroundColor: c.surface, borderColor: focused ? c.primary : c.border }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any), style]} />
    </View>
  );
});

/**
 * .avatar: the person's profile photo, else their first letter on their colour (always the same for the same name).
 * A group: its photo, else (as WeChat) a grid of its members' pictures (faces), else the group icon.
 */
export function Avatar({ name, group, size = 48, photo, faces }: { name: string; group?: boolean; size?: number; photo?: string | null; faces?: { name: string; avatar?: string }[] }) {
  const c = useColors();
  const { server } = useApp();
  const big = size >= 48;
  const radius = group ? Math.round(size * 0.29) : size / 2;
  if (photo) {
    return <Image accessibilityElementsHidden source={{ uri: `${server}/api/chat-file/${photo}` }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.surface, flexShrink: 0 }} resizeMode="cover" />;
  }
  if (group && faces?.length) {
    // (WeChat's: 2 across for up to 4, 3 across for more; centred rows, a little gap.)
    const n = Math.min(9, faces.length), per = n <= 4 ? 2 : 3, gap = Math.max(1, size * 0.04);
    const cell = (size - gap * (per + 1)) / per;
    const rows: (typeof faces)[] = [];
    const list = faces.slice(0, n);
    const first = n % per || per;
    rows.push(list.slice(0, first));
    for (let i = first; i < n; i += per) rows.push(list.slice(i, i + per));
    return (
      <View accessibilityElementsHidden importantForAccessibility="no"
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.surface, overflow: 'hidden', justifyContent: 'center', gap, padding: gap, flexShrink: 0 }}>
        {rows.map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'center', gap }}>
            {r.map((f, j) => f.avatar ? (
              <Image key={j} source={{ uri: `${server}/api/chat-file/${f.avatar}` }} style={{ width: cell, height: cell, borderRadius: 2 }} resizeMode="cover" />
            ) : (
              <View key={j} style={{ width: cell, height: cell, borderRadius: 2, backgroundColor: avatarColor(f.name || '?', c.scheme), alignItems: 'center', justifyContent: 'center' }}>
                <T style={{ color: c.text, fontSize: Math.max(8, cell * 0.5), fontWeight: '600', lineHeight: cell }}>{([...(f.name || '?')][0] || '?').toUpperCase()}</T>
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ width: size, height: size, borderRadius: group ? 14 : size / 2, backgroundColor: avatarColor(name || '?', c.scheme), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {group ? (
        <Icon name="friends" size={24} color={c.text} />
      ) : (
        <T style={{ color: c.text, fontSize: big ? 20 : 15, fontWeight: '600' }}>{([...(name || '?')][0] || '?').toUpperCase()}</T>
      )}
    </View>
  );
}

/**
 * A round icon button: .more-btn (40, no background) or a title bar's (48). bare: an .icon-btn whose icon has no size
 * of its own in the web app's CSS — it's drawn 28 across, a little above the middle.
 */
export const RoundBtn = forwardRef<ViewInstance, { icon: IconName; label: string; onPress?: () => void; size?: number; iconSize?: number; on?: boolean; color?: string; bare?: boolean; style?: StyleProp<ViewStyle>; testID?: string } & Omit<PressableProps, 'style' | 'children'>>(
  function RoundBtn({ icon, label, onPress, size = 40, iconSize = 24, on, color, bare, style, testID, ...rest }, ref) {
    const c = useColors();
    return (
      <Pressable
        ref={ref}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t(label)}
        onPress={onPress}
        {...rest}
        style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, bare && { paddingBottom: 6.6 }, on && { backgroundColor: c.pill }, style]}>
        <Icon name={icon} size={bare ? 28 : iconSize} color={color || c.text} />
      </Pressable>
    );
  },
);

/** .title-bar: back on the left, the title in the middle (and a line under it), its ⋯ on the right. */
export function TitleBar({ title, sub, onBack, backLabel = 'Back', menu }: { title: string; sub?: ReactNode; onBack: () => void; backLabel?: string; menu?: ReactNode }) {
  useScreenBack(onBack); // (Android's back does the same)
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.titleBar, { backgroundColor: c.card, paddingTop: 6 + insets.top }]} testID="title-bar">
      <RoundBtn icon="back" label={backLabel} size={48} iconSize={26} onPress={onBack} testID="tb-back" />
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        <T style={[styles.tbTitle, { color: c.text }]} numberOfLines={1}>{title}</T>
        {typeof sub === 'string' ? <T style={{ fontSize: 12, color: c.muted }} numberOfLines={1}>{sub}</T> : sub}
      </View>
      {menu || <View style={{ width: 48 }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  textBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 20 },
  smallText: { paddingVertical: 8, paddingHorizontal: 10 },
  textBtnLabel: { fontSize: 17, fontWeight: '500' },
  filled: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 22, paddingVertical: 11, paddingHorizontal: 22 },
  small: { paddingVertical: 8, paddingHorizontal: 16 },
  btnLabel: { fontSize: 16, fontWeight: '500' },
  field: { marginBottom: 14 },
  fieldLabel: { fontSize: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17, lineHeight: 17 * LH, fontFamily: FONT },
  titleBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingBottom: 6, boxShadow: '0 0 10px rgba(0,0,0,0.12)', zIndex: 2 },
  tbTitle: { fontSize: 16, fontWeight: '600' },
});
