// Small pieces drawn as the web app draws them: blocks spaced as CSS spaces them (margins between neighbours collapse
// to the larger), the outlined pill buttons (.bd-jump, .bd-translate, .g-btn), the text buttons (.text-btn), and the
// switch (.switch).
import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { t } from '../../lib/i18n';
import { useColors } from '../../theme';
import { BUTTON_WEB, font } from './look';

/** One block in a <Flow>: its top and bottom margins (CSS px). */
export function B({ children, style, onLayout }: { children?: ReactNode; mt?: number; mb?: number; style?: StyleProp<ViewStyle>; onLayout?: ViewProps['onLayout'] }) {
  return <View style={style} onLayout={onLayout}>{children}</View>;
}
type BProps = { mt?: number; mb?: number; style?: StyleProp<ViewStyle>; children?: ReactNode; onLayout?: ViewProps['onLayout'] };

/**
 * Blocks one under another, spaced as CSS block flow spaces them: between two neighbours the larger of the first's
 * bottom margin and the second's top margin; the first's top margin and the last's bottom margin kept (`edges`).
 * Children are <B mt mb> (anything else counts as margins 0); null children don't take part.
 */
// `after`: the bottom margin of what's just above (outside this Flow), which the first block's top margin collapses with.
export function Flow({ children, style, edges = true, after = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; edges?: boolean; after?: number }) {
  const items: ReactElement<BProps>[] = [];
  const add = (ch: ReactNode) =>
    Children.forEach(ch, (x) => {
      if (!isValidElement(x)) return;
      if (x.type === Fragment) return add((x.props as { children?: ReactNode }).children);
      items.push(x as ReactElement<BProps>);
    });
  add(children);
  return (
    <View style={style}>
      {items.map((x, i) => {
        const p = x.type === B ? x.props : {};
        const prev = i ? (items[i - 1].type === B ? items[i - 1].props.mb || 0 : 0) : 0;
        const mt = i ? Math.max(prev, p.mt || 0) : edges ? Math.max(after, p.mt || 0) - after : 0;
        const mb = i === items.length - 1 && edges ? p.mb || 0 : 0;
        return (
          // (Always a handler: on the web a layout handler given to an existing view later is never called.)
          <View key={x.key ?? i} onLayout={(e) => (x.type === B ? p.onLayout?.(e) : undefined)} style={[x.type === B ? p.style : null, { marginTop: mt, marginBottom: mb }]}>
            {x.type === B ? p.children : x}
          </View>
        );
      })}
    </View>
  );
}

/** An outlined pill: 600 12px, padding 2px 10px (1px 9px with a 2px outline), radius 12. `filled`: pressed (.g-btn). */
export function Pill({ label, onPress, color, strong, busy, filled, accessibilityLabel, raw }: { label: string; onPress: () => void; color?: string; strong?: boolean; busy?: boolean; filled?: boolean; accessibilityLabel?: string; raw?: boolean }) {
  const c = useColors();
  const col = color || c.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
      accessibilityState={filled != null ? { selected: filled } : undefined}
      onPress={busy ? undefined : onPress}
      style={[
        { borderColor: col, borderWidth: strong ? 2 : 1, borderRadius: 12, paddingVertical: strong ? 1 : 2, paddingHorizontal: strong ? 9 : 10, backgroundColor: filled ? col : 'transparent', opacity: busy ? 0.6 : 1 },
        BUTTON_WEB,
      ]}>
      <Text style={[font(12, 'normal', '600'), { color: filled ? c.onPrimary : col }]}>
        {raw ? label : t(label)}
        {busy ? ' …' : ''}
      </Text>
    </Pressable>
  );
}

/** A text button (.text-btn): primary, 500; `size` and padding as the place it's used sets them. */
export function TextBtn({ label, onPress, size = 14, pad = [2, 0] }: { label: string; onPress: () => void; size?: number; pad?: [number, number] }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[{ paddingVertical: pad[0], paddingHorizontal: pad[1], alignSelf: 'flex-start', borderRadius: 20 }, BUTTON_WEB]}>
      <Text style={[font(size, 1.45, '500'), { color: c.primary }]}>{t(label)}</Text>
    </Pressable>
  );
}

/** The web app's switch: 56×34, a 2px outline, the knob growing when on. */
export function Switch({ value, onValueChange, disabled, accessibilityLabel }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean; accessibilityLabel?: string }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={[
        { width: 56, height: 34, borderRadius: 17, borderWidth: 2, borderColor: value ? c.primary : c.muted, backgroundColor: value ? c.primary : c.surface, opacity: disabled ? 0.5 : 1 },
        BUTTON_WEB,
      ]}>
      <View
        style={
          value
            ? { position: 'absolute', left: 24, top: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: c.onPrimary }
            : { position: 'absolute', left: 6, top: 5, width: 20, height: 20, borderRadius: 10, backgroundColor: c.muted }
        }
      />
    </Pressable>
  );
}
