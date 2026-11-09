import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewInstance, type ViewStyle } from 'react-native';

import type { Color } from '../lib/bible';
import { t } from '../lib/i18n';
import { useColors } from '../theme';
import { openMenu, showTip, type IconName, type MenuItem, type Rect } from './overlay';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'danger' | 'plain';
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
}) {
  const c = useColors();
  const bg = variant === 'primary' ? c.primary : 'transparent';
  const fg = variant === 'primary' ? c.onPrimary : variant === 'danger' ? c.danger : c.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: variant === 'plain' ? 'transparent' : variant === 'danger' ? c.danger : c.primary },
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{t(label)}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const c = useColors();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.label, { color: c.muted }]}>{t(label)}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }, style]}
      />
    </View>
  );
}

export function Card({ children, style, accent }: { children: ReactNode; style?: ViewStyle; accent?: string }) {
  const c = useColors();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.card, borderColor: c.border },
        accent ? { borderLeftColor: accent, borderLeftWidth: 4 } : null,
        style,
      ]}>
      {children}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors();
  if (!children) return null;
  return <Text style={{ color: c.danger, fontSize: 14 }}>{children}</Text>;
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

export function Swatch({ color, selected, onPress, size = 30 }: { color: Color; selected?: boolean; onPress: () => void; size?: number }) {
  const c = useColors();
  const tip = useTip(t(color));
  return (
    <Pressable
      {...tip}
      accessibilityRole="button"
      accessibilityLabel={t(color)}
      accessibilityState={selected != null ? { selected } : undefined}
      onPress={onPress}
      hitSlop={6}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.highlight[color],
        borderWidth: selected ? 3 : 1,
        borderColor: selected ? c.text : c.border,
      }}
    />
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={[styles.segmented, { backgroundColor: c.surface }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segment, on && { backgroundColor: c.primary }]}>
            <Text style={{ color: on ? c.onPrimary : c.text, fontWeight: '600' }}>{t(o.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** An icon-only button; a long press shows what it does (its name) in a small bubble, without pressing it. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  size = 22,
  pressed: on,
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
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      accessibilityState={on != null ? { selected: on } : undefined}
      hitSlop={hitSlop}
      onPress={() => rect(onPress)}
      onLongPress={() => rect((r) => showTip(t(label), r))}
      delayLongPress={450}
      style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: c.surface }, style]}>
      <Ionicons name={icon} size={size} color={color || c.text} />
    </Pressable>
  );
}

/** The ⋯ button: a menu of the page's options (items worked out when it opens, if a function). */
export function MoreButton({ items, color }: { items: MenuItem[] | (() => (MenuItem | null | false | undefined)[]); color?: string }) {
  return <IconButton icon="ellipsis-horizontal" label="More options" color={color} onPress={(r) => openMenu(typeof items === 'function' ? items() : items, r)} />;
}

const styles = StyleSheet.create({
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  button: { borderRadius: 22, borderWidth: 1.5, paddingVertical: 11, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 8 },
  segmented: { flexDirection: 'row', borderRadius: 20, padding: 3 },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 17 },
});
