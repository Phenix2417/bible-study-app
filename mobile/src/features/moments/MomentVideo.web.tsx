// A video in a Moments post (web): the first on screen plays muted and looping; a tap plays it full screen with sound.
import { createElement, useEffect, useRef } from 'react';
import { Pressable, View, type ViewInstance } from 'react-native';

import { Icon } from '../chat/ui';

/** onLongPress: WeChat's options for it (features/moments/videoMenu.tsx). boxRef: its box, to tell whether it's fully on
 *  screen (only then does it play by itself). */
export function MomentVideo({ uri, size, active, onLongPress, boxRef }: { uri: string; size: number; active: boolean; onOpen?: () => void; onLongPress?: () => void; boxRef?: (v: ViewInstance | null) => void }) {
  const el = useRef<HTMLVideoElement | null>(null);
  const full = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const v = el.current;
    if (!v || full.current) return;
    if (active) v.play().catch(() => {});
    else v.pause();
  }, [active]);
  useEffect(() => {
    const done = () => {
      const v = el.current;
      if (!v || document.fullscreenElement || (v as any).webkitDisplayingFullscreen) return;
      full.current = false;
      v.muted = true;
      v.controls = false;
      if (!activeRef.current) v.pause();
    };
    document.addEventListener('fullscreenchange', done);
    el.current?.addEventListener('webkitendfullscreen', done);
    return () => document.removeEventListener('fullscreenchange', done);
  }, []);
  const open = async () => {
    const v = el.current as any;
    if (!v) return;
    full.current = true;
    v.currentTime = 0;
    v.muted = false;
    v.controls = true;
    v.play().catch(() => {});
    try {
      if (v.requestFullscreen) await v.requestFullscreen();
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    } catch { /* */ }
  };
  return (
    <Pressable ref={boxRef} testID="moment-video" accessibilityRole="button" accessibilityLabel="Play video" onPress={open} onLongPress={onLongPress} delayLongPress={450}
      style={{ width: size, height: size, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000' }}>
      {createElement('video', { ref: el, src: uri, muted: true, loop: true, playsInline: true, preload: 'metadata', style: { width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' } })}
      {!active ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="play" size={34} color="#ffffff" />
        </View>
      ) : null}
    </Pressable>
  );
}
