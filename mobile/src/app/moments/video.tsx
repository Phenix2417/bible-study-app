// A Moments video full screen (opened by tapping it in the feed): the app's own player — from the start, with sound,
// the player's own controls — so holding it opens its options (features/moments/videoMenu.tsx), as in WeChat. (The
// phone's own full-screen player, used before, can't take a hold.) Phones only; a browser plays it full screen itself.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useMemo } from 'react';
import { Pressable, StatusBar, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { chatFileUrl } from '../../features/chat/content';
import type { ChatFile } from '../../features/chat/types';
import { Icon } from '../../features/chat/ui';
import { VideoMenuLayer, videoMenu } from '../../features/moments/videoMenu';
import { useScreenBack } from '../../lib/back';
import { useApp } from '../../state/AppState';

export default function MomentVideoPage() {
  const { file } = useLocalSearchParams<{ file: string }>();
  const f = useMemo(() => { try { return JSON.parse(String(file)) as ChatFile; } catch { return null; } }, [file]);
  const { server, api } = useApp();
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(f ? chatFileUrl(server, f) : null, (p) => {
    p.loop = false;
    p.muted = false;
    p.play();
  });
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/moments'));
  useScreenBack(back);
  // (Holding lets taps through to the player's own controls: a native long-press gesture, as on chat's videos.)
  const hold = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(450)
        .runOnJS(true)
        .onStart(() => {
          if (!f) return;
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          videoMenu(api, server, f);
        }),
    [api, server, f],
  );
  return (
    <View style={styles.page} testID="moment-video-page">
      <StatusBar barStyle="light-content" />
      <GestureDetector gesture={hold}>
        <View style={{ flex: 1 }} collapsable={false}>
          <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls fullscreenOptions={{ enable: false }} />
        </View>
      </GestureDetector>
      <Pressable testID="moment-video-close" accessibilityRole="button" accessibilityLabel="Close" onPress={back} hitSlop={12}
        style={[styles.close, { top: insets.top + 8 }]}>
        <Icon name="close" size={26} color="#ffffff" />
      </Pressable>
      <VideoMenuLayer />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  close: { position: 'absolute', left: 12, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
});
