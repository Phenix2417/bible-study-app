// A video in a Moments post (phones: expo-video). As in WeChat: the first video wholly on screen plays by itself, muted
// and looping (`active`); a tap opens it full screen (app/moments/video.tsx: the app's own player, from the start with
// sound); holding it opens its options (features/moments/videoMenu.tsx).
//
// The hold is a native long-press gesture, not the Pressable's onLongPress: on Android the video's native view kept
// the press from ever becoming a long one (the owner: "long press … didn't work"), as with chat's video bubbles.
import * as Haptics from 'expo-haptics';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo } from 'react';
import { Pressable, View, type ViewInstance } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { Icon } from '../chat/ui';

/** onOpen: full screen. onLongPress: its options. boxRef: its box, to tell whether it's wholly on screen. */
export function MomentVideo({ uri, size, active, onOpen, onLongPress, boxRef }: { uri: string; size: number; active: boolean; onOpen: () => void; onLongPress?: () => void; boxRef?: (v: ViewInstance | null) => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.loop = true;
  });
  useEffect(() => {
    try {
      if (active) player.play();
      else player.pause();
    } catch { /* released */ }
  }, [active, player]);
  const hold = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(450)
        .runOnJS(true)
        .onStart(() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onLongPress?.();
        }),
    [onLongPress],
  );
  return (
    <GestureDetector gesture={hold}>
      <Pressable ref={boxRef} testID="moment-video" accessibilityRole="button" accessibilityLabel="Play video" onPress={onOpen}
        style={{ width: size, height: size, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000' }}>
        <View pointerEvents="none" style={{ flex: 1 }}>
          <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
        </View>
        {!active ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={34} color="#ffffff" />
          </View>
        ) : null}
      </Pressable>
    </GestureDetector>
  );
}
