// A video sent in chat, on phones: expo-video's player with its controls (full screen and picture in picture). While
// it plays, the chat's mini player follows it.
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { View, type ViewStyle } from 'react-native';

import { changed, follow, unfollow, type Media } from '../mini';
import { aspectKnown, fitBox, noteAspect, useAspect } from '../videoAspect';

/** Learns a video's shape from its first frame (turned upright, unlike the video track's own size). */
export function probeAspect(player: ReturnType<typeof useVideoPlayer>, uri: string) {
  if (aspectKnown(uri)) return;
  player.generateThumbnailsAsync(0, { maxWidth: 96, maxHeight: 96 })
    .then(([t]) => t && t.height > 0 && noteAspect(uri, t.width / t.height))
    .catch(() => {});
}

/** `fit`: the frame is fitted to the video's shape, its longer side this long. */
export function ChatVideo({ uri, style, anchor, fit }: { uri: string; style?: ViewStyle; anchor?: number; fit?: number }) {
  const player = useVideoPlayer(uri, (p) => {
    p.timeUpdateEventInterval = 0.5;
  });
  const ratio = useAspect(uri);
  useEffect(() => { if (fit) probeAspect(player, uri); }, [player, uri, fit]);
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
    <View style={[{ overflow: 'hidden', borderRadius: 10, backgroundColor: '#000' }, fit ? fitBox(ratio, fit, { width: fit, height: fit * 0.75 }) : null, style]}>
      <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" allowsPictureInPicture />
    </View>
  );
}
