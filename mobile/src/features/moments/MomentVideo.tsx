// A video in a Moments post (phones: expo-video). As in WeChat: the first video on screen plays by itself, muted and
// looping (`active`); a tap opens it full screen, playing from the start with sound; back from full screen it's muted
// again (and plays on only while it's the one on screen).
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef } from 'react';
import { Pressable, View, type ViewInstance } from 'react-native';

import { Icon } from '../chat/ui';

/** onLongPress: WeChat's options for it (features/moments/videoMenu.tsx). boxRef: its box, to tell whether it's fully on
 *  screen (only then does it play by itself). */
export function MomentVideo({ uri, size, active, onLongPress, boxRef }: { uri: string; size: number; active: boolean; onLongPress?: () => void; boxRef?: (v: ViewInstance | null) => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.loop = true;
  });
  const view = useRef<VideoView>(null);
  const full = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (full.current) return;
    try {
      if (active) player.play();
      else player.pause();
    } catch { /* released */ }
  }, [active, player]);
  const open = async () => {
    try {
      player.currentTime = 0;
      player.muted = false;
      player.play();
      full.current = true;
      await view.current?.enterFullscreen();
    } catch { /* */ }
  };
  return (
    <Pressable ref={boxRef} testID="moment-video" accessibilityRole="button" accessibilityLabel="Play video" onPress={open} onLongPress={onLongPress} delayLongPress={450}
      style={{ width: size, height: size, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000' }}>
      <View pointerEvents="none" style={{ flex: 1 }}>
        <VideoView ref={view} player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false}
          fullscreenOptions={{ enable: true }}
          onFullscreenExit={() => {
            full.current = false;
            try {
              player.muted = true;
              if (!activeRef.current) player.pause();
            } catch { /* */ }
          }} />
      </View>
      {!active ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="play" size={34} color="#ffffff" />
        </View>
      ) : null}
    </Pressable>
  );
}
