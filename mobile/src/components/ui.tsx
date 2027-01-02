// The app's buttons, fields and cards, drawn as the web app's (public/styles.css: .filled-btn, .tonal-btn, .text-btn,
// .field, .card, .segmented, .swatch, .icon-btn, .more-btn, .title-bar).
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Color } from '../lib/bible';
import { useScreenBack } from '../lib/back';
import { t } from '../lib/i18n';
import { useColors } from '../theme';
import { AnyIcon, Icon } from './Icon';
import { openMenu, showTip, type IconName, type MenuItem, type Rect } from './overlay';

export { FilledButton, SheetActions, SheetTitle, TextButton, TonalButton } from './overlay';

/** A text box shows it has the focus by its border in the app's colour (.field input:focus), not the browser's ring. */
export const NO_RING = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

/**
 * A button with words. `primary`: .filled-btn (the app's colour); `outline` / `tonal`: .tonal-btn (the pill colour);
 * `plain` / `text`: .text-btn (the app's colour, no background); `danger`: .text-btn.danger (the error colour);
 * `dangerFilled`: .filled-btn.danger-btn.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  style,
  textStyle,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'danger' | 'plain' | 'tonal' | 'text' | 'dangerFilled';
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
}) {
  const c = useColors();
  const kind = variant === 'outline' ? 'tonal' : variant === 'plain' ? 'text' : variant;
  const text = kind === 'text' || kind === 'danger';
  const bg = kind === 'primary' ? c.primary : kind === 'dangerFilled' ? c.danger : kind === 'tonal' ? c.pill : 'transparent';
  const fg = kind === 'primary' ? c.onPrimary : kind === 'dangerFilled' ? c.onError : kind === 'tonal' ? c.text : kind === 'danger' ? c.danger : c.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        text ? styles.textBtn : styles.button,
        { backgroundColor: bg },
        pressed && text && { backgroundColor: c.scheme === 'dark' ? 'rgba(143,220,196,0.14)' : 'rgba(0,107,88,0.14)' },
        pressed && !text && { opacity: 0.9 },
        disabled && { opacity: 0.5 },
        style,
      ]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[text ? styles.textBtnText : styles.buttonText, { color: fg }, textStyle]}>{t(label)}</Text>}
    </Pressable>
  );
}

/** .field: its name (muted, 14px) over a box (the surface colour, a divider-coloured line, 12 round; 17px). */
export function Field(props: TextInputProps & { label: string; right?: ReactNode }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const { label, style, right, onFocus, onBlur, ...rest } = props;
  const input = (
    <TextInput
      placeholderTextColor={c.muted}
      autoCapitalize="none"
      autoCorrect={false}
      {...rest}
      onFocus={(e) => (setFocused(true), onFocus?.(e))}
      onBlur={(e) => (setFocused(false), onBlur?.(e))}
      style={[styles.input, NO_RING, { color: c.text, borderColor: focused ? c.primary : c.border, backgroundColor: c.surface }, right ? { flex: 1, minWidth: 0 } : null, style]}
    />
  );
  return (
    <View>
      <Text style={[styles.label, { color: c.muted }]}>{t(label)}</Text>
      {right ? (
        <View style={styles.inlineField}>
          {input}
          {right}
        </View>
      ) : (
        input
      )}
    </View>
  );
}

/** .card: the surface colour, 24 round, 18px inside. (`accent`: a coloured line down its left side.) */
export function Card({ children, style, accent }: { children: ReactNode; style?: ViewStyle; accent?: string }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.surface }, accent ? { borderLeftColor: accent, borderLeftWidth: 4 } : null, style]}>{children}</View>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors();
  if (!children) return null;
  return <Text style={{ color: c.danger, fontSize: 16, lineHeight: 23.2, marginBottom: 16 }}>{children}</Text>;
}

/**
 * A long press on an icon-only button (a colour, A−/A+, a note's marker…) shows what it does — its name — in a small
 * bubble by it, without pressing it (as the web app's ICON_BUTTONS). Spread on the Pressable: `{...useTip(label)}`.
 */
export function useTip(label: string) {
  const ref = useRef<ViewInstance>(null);
  return {
    ref,
    delayLongPress: 450,
    onLongPress: () => {
      const show = (x: number, y: number, width: number, height: number) => showTip(label, { x, y, width, height });
      if (ref.current) ref.current.measureInWindow(show);
    },
  };
}

/** .swatch: a round highlight colour, 34px (28 in the selection bubble); a ring in the text's colour when chosen. */
export function Swatch({ color, selected, onPress, size = 34, label }: { color: Color; selected?: boolean; onPress: () => void; size?: number; label?: string }) {
  const c = useColors();
  const name = label || t(color);
  const tip = useTip(name);
  return (
    <Pressable
      {...tip}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={selected != null ? { selected } : undefined}
      onPress={onPress}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.highlight[color], borderWidth: 2, borderColor: selected ? c.text : 'transparent' }}
    />
  );
}

/** .segmented: two (or more) halves in a muted outline, 22 round; the one chosen on the pill colour. */
export function Segmented<T extends string>({ value, options, onChange, style }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; style?: ViewStyle }) {
  const c = useColors();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { borderColor: c.muted }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)} style={[styles.segment, on && { backgroundColor: c.pill }]}>
            <Text style={{ color: c.text, fontWeight: '500', fontSize: 16, lineHeight: 23.2 }}>{t(o.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** An icon-only button (.icon-btn, 40×40); a long press shows what it does (its name) in a small bubble, without pressing it. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  size = 24,
  pressed: on,
  expanded,
  filled,
  style,
  hitSlop = 6,
}: {
  icon: IconName;
  label: string;
  onPress: (rect: Rect) => void;
  color?: string;
  size?: number;
  /** A button that's on (aria-pressed): e.g. the bookmark of a bookmarked chapter. */
  pressed?: boolean;
  /** Its menu is open (aria-expanded): on the pill colour. */
  expanded?: boolean;
  /** The icon filled in its colour (a bookmarked chapter's bookmark). */
  filled?: boolean;
  style?: ViewStyle;
  hitSlop?: number;
}) {
  const c = useColors();
  const ref = useRef<ViewInstance>(null);
  // (Where the button is on the screen, for a menu or bubble by it.)
  const rect = (fn: (r: Rect) => void) => {
    if (ref.current) ref.current.measureInWindow((x, y, width, height) => fn({ x, y, width, height }));
    else fn({ x: 0, y: 0, width: 0, height: 0 });
  };
  const ink = color || c.text;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      accessibilityState={on != null ? { selected: on } : expanded != null ? { expanded } : undefined}
      hitSlop={hitSlop}
      onPress={() => rect(onPress)}
      onLongPress={() => rect((r) => showTip(t(label), r))}
      delayLongPress={450}
      style={[styles.iconBtn, expanded && { backgroundColor: c.pill }, style]}>
      <AnyIcon name={icon} size={size} color={ink} fill={filled ? ink : undefined} />
    </Pressable>
  );
}

/** The ⋯ button (.more-btn): a menu of the page's options (items worked out when it opens, if a function). */
export function MoreButton({ items, color, style, size = 24 }: { items: MenuItem[] | (() => (MenuItem | null | false | undefined)[]); color?: string; style?: ViewStyle; size?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <IconButton
      icon="more"
      label="More options"
      color={color}
      size={size}
      expanded={open}
      style={style}
      onPress={(r) => {
        setOpen(true);
        openMenu(typeof items === 'function' ? items() : items, r, { onClose: () => setOpen(false) });
      }}
    />
  );
}

/**
 * The title bar of every page you go into (.title-bar): back at the left, the title in the middle (a line under it),
 * its ⋯ (or other buttons) at the right; the soft surface colour with a light shadow. Reaches under the status bar.
 */
export function TitleBar({ title, sub, onBack, backLabel = 'Back', menu, actions, titleStyle }: { title: ReactNode; sub?: ReactNode; onBack: () => void; backLabel?: string; menu?: ReactNode; actions?: ReactNode; titleStyle?: TextStyle }) {
  useScreenBack(onBack); // (Android's back does the same)
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.titleBar, { backgroundColor: c.card, paddingTop: 6 + insets.top }]}>
      <IconButton icon="back" label={backLabel} onPress={onBack} size={26} style={styles.tbBtn} />
      {actions ? <View style={{ width: 48 }} /> : null}
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        {typeof title === 'string' ? (
          <Text numberOfLines={1} style={[styles.tbTitle, { color: c.text }, titleStyle]}>
            {title}
          </Text>
        ) : (
          title
        )}
        {sub == null ? null : typeof sub === 'string' ? (
          <Text numberOfLines={1} style={[styles.tbSub, { color: c.muted }]}>
            {sub}
          </Text>
        ) : (
          sub
        )}
      </View>
      {actions}
      {menu || <View style={{ width: 48 }} />}
    </View>
  );
}
/** A title bar's own ⋯ (48×48, a 26px icon). */
export function TitleBarMore(props: Parameters<typeof MoreButton>[0]) {
  return <MoreButton size={26} {...props} style={{ ...styles.tbBtn, ...props.style }} />;
}

/** .hint: a muted line (margin 6px 0 18px). */
export function Hint({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const c = useColors();
  return <Text style={[{ color: c.muted, fontSize: 16, lineHeight: 23.2, marginTop: 6, marginBottom: 18 }, style]}>{children}</Text>;
}

/**
 * .info-rows: a name (muted, 14px) and its value (15px) on each line, the names in a column as wide as the widest
 * (grid: max-content 1fr; gap 8px 16px). Rows with no value are left out.
 */
export function InfoRows({ rows, style }: { rows: [string, string | null | undefined][]; style?: ViewStyle }) {
  const c = useColors();
  const shown = rows.filter(([, v]) => v && String(v).trim());
  const [widths, setWidths] = useState<Record<number, number>>({});
  // (+1: a width given in whole pixels must not wrap the widest name)
  const labelW = Math.max(0, ...Object.values(widths)) + 1;
  return (
    <View style={[{ gap: 8, marginBottom: 8 }, style]}>
      {/* (each name's own width, measured out of sight) */}
      <View style={{ position: 'absolute', opacity: 0, left: 0, top: 0, width: 2000, alignItems: 'flex-start' }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {shown.map(([k], i) => (
          <View key={i} style={{ flexDirection: 'row' }}>
            <Text numberOfLines={1} style={[styles.infoLabel, { flexShrink: 0 }]} onLayout={(e) => { const w = e.nativeEvent.layout.width; setWidths((x) => (x[i] === w ? x : { ...x, [i]: w })); }}>
              {k}
            </Text>
          </View>
        ))}
      </View>
      {shown.map(([k, v], i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start', opacity: labelW > 1 ? 1 : 0 }}>
          <Text style={[styles.infoLabel, { color: c.muted, width: labelW > 1 ? labelW : undefined }]}>{k}</Text>
          <Text style={[styles.infoValue, { color: c.text }]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

void Icon;

const styles = StyleSheet.create({
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  button: { borderRadius: 22, paddingVertical: 11, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '500', lineHeight: 23.2 },
  textBtn: { borderRadius: 20, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  textBtnText: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  label: { fontSize: 14, lineHeight: 20.3, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, lineHeight: 24.65 },
  inlineField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderRadius: 24, padding: 18, gap: 8 },
  segmented: { flexDirection: 'row', borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  segment: { flex: 1, alignItems: 'center', padding: 10 },
  titleBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingBottom: 6, zIndex: 2, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 5, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  tbBtn: { width: 48, height: 48, borderRadius: 24 },
  tbTitle: { fontSize: 16, fontWeight: '600', lineHeight: 23.2 },
  tbSub: { fontSize: 12, lineHeight: 17.4 },
  infoLabel: { fontSize: 14, lineHeight: 20.3 },
  infoValue: { flex: 1, fontSize: 15, lineHeight: 21.75 },
});
