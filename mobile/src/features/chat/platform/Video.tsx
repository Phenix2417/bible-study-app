// A video sent in chat, on phones: expo-video's player with its controls (full screen and picture in picture). While
// it plays, the chat's mini player follows it.
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { View, type ViewStyle } from 'react-native';

import { changed, follow, unfollow, type Media } from '../mini';

export function ChatVideo({ uri, style, anchor }: { uri: string; style?: ViewStyle; anchor?: number }) {
  const player = useVideoPlayer(uri, (p) => {
    p.timeUpdateEventInterval = 0.5;
  });
  useEffect(() => {
    if (anchor == null) return;
    const media: Media = {
      anchor,
      kind: 'video',
      play: () => player.play(),
      pause: () => player.pause(),
      seek: (sec) => (player.currentTime = sec),
      playing: () => player.playing,
      time: () => player.currentTime || 0,
      duration: () => player.duration || 0,
    };
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => (isPlaying ? follow(media) : changed(media))),
      player.addListener('timeUpdate', () => changed(media)),
      player.addListener('playToEnd', () => unfollow(media)),
    ];
    return () => {
      subs.forEach((s) => s.remove());
      unfollow(media);
    };
  }, [player, anchor]);
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 10, backgroundColor: '#000' }, style]}>
      <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" allowsPictureInPicture />
    </View>
  );
}
