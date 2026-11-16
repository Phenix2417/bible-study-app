// The on-screen keyboard, so a box to type in stays just above it (as in WeChat).
// Phones: KeyboardAvoidingView with 'padding' on Android too (the app is edge to edge, so Android doesn't shrink the
// window for the keyboard); `shown` lets a screen drop its bottom inset (the navigation bar is under the keyboard).
// Browsers: the page asks to be resized for the keyboard (interactive-widget=resizes-content, public/index.html);
// where a browser ignores that (Safari, older Chrome), `inset` is how much of the page the keyboard covers, from
// visualViewport, to pad the bottom with.
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type ViewProps } from 'react-native';

export const KEYBOARD_BEHAVIOR: 'padding' | undefined = Platform.OS === 'web' ? undefined : 'padding';

export function useKeyboard(): { shown: boolean; inset: number } {
  const [state, setState] = useState({ shown: false, inset: 0 });
  useEffect(() => {
    if (Platform.OS !== 'web') {
      const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setState({ shown: true, inset: 0 }));
      const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setState({ shown: false, inset: 0 }));
      return () => {
        a.remove();
        b.remove();
      };
    }
    const vv: any = (globalThis as any).visualViewport;
    const w: any = globalThis as any;
    if (!vv) return;
    const update = () => {
      const covered = Math.max(0, Math.round(w.innerHeight - vv.height - vv.offsetTop));
      const inset = covered > 80 ? covered : 0; // (a few pixels of browser bars aren't a keyboard)
      setState((s) => (s.inset === inset && s.shown === inset > 0 ? s : { shown: inset > 0, inset }));
      // (Safari scrolls the whole page up to show the box; it's kept in place, the padding does the job.)
      if (inset && w.scrollY) w.scrollTo(0, 0);
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return state;
}

/**
 * Keeps whatever's inside clear of the keyboard: around the whole app (_layout.tsx) and inside each layer drawn on
 * top of it (sheets, which are their own Modal), so every box to type in stays above the keyboard.
 */
export function KeyboardSafe({ style, children, ...rest }: ViewProps & { children?: ReactNode }) {
  const kb = useKeyboard();
  return (
    <KeyboardAvoidingView behavior={KEYBOARD_BEHAVIOR} style={[{ flex: 1 }, style, kb.inset ? { paddingBottom: kb.inset } : null]} {...rest}>
      {children}
    </KeyboardAvoidingView>
  );
}
