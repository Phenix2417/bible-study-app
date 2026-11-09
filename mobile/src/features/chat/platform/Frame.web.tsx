// A player or post from another site, on the web: an iframe (as public/app.js). X and Instagram posts (and TikTok, if
// it says) tell the page how tall they are: the frame takes that height.
import { createElement, useEffect, useRef, useState } from 'react';
import { View, type ViewStyle } from 'react-native';

import { FIT_ORIGIN, heightFromMessage, type Fit } from '../embedSize';

// The frames that fit themselves, by the window inside them.
const fitting = new Map<Window, (h: number) => void>();
let listening = false;
function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('message', (e) => {
    if (!FIT_ORIGIN.test(e.origin) || !e.source) return;
    const set = fitting.get(e.source as Window);
    const h = set && heightFromMessage(e.data);
    if (h) set!(h);
  });
}

export function Frame({ src, style, fit }: { src: string; style?: ViewStyle; fit?: Fit }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const win = ref.current?.contentWindow;
    if (!fit || !win) return;
    listen();
    fitting.set(win, setHeight);
    return () => {
      fitting.delete(win);
    };
  }, [fit, src]);
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 12, backgroundColor: '#000' }, style, height ? { height } : null]}>
      {createElement('iframe', {
        ref,
        src,
        title: 'Video',
        loading: 'lazy',
        allowFullScreen: true,
        referrerPolicy: 'strict-origin-when-cross-origin',
        allow: 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
        style: { width: '100%', height: '100%', border: 0, display: 'block' },
      })}
    </View>
  );
}
