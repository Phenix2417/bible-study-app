// A video sent in chat, on the web: the browser's own player. While it plays, the chat's mini player follows it.
import { createElement, useEffect, useRef } from 'react';
import { View, type ViewStyle } from 'react-native';

import { changed, follow, unfollow, type Media } from '../mini';
import { fitBox, noteAspect, useAspect } from '../videoAspect';

/** `fit`: the frame is fitted to the video's shape, its longer side this long. */
export function ChatVideo({ uri, style, anchor, fit }: { uri: string; style?: ViewStyle; anchor?: number; fit?: number }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const ratio = useAspect(uri);
  useEffect(() => {
    const v = ref.current;
    if (!v || anchor == null) return;
    const media: Media = {
      anchor,
      kind: 'video',
      play: () => void v.play().catch(() => {}),
      pause: () => v.pause(),
      seek: (sec) => (v.currentTime = sec),
      playing: () => !v.paused && !v.ended,
      time: () => v.currentTime || 0,
      duration: () => (isFinite(v.duration) ? v.duration : 0),
    };
    const onPlay = () => follow(media);
    const onChange = () => changed(media);
    const onEnded = () => unfollow(media);
    const events = ['pause', 'timeupdate', 'durationchange', 'loadedmetadata'];
    v.addEventListener('play', onPlay);
    v.addEventListener('ended', onEnded);
    for (const e of events) v.addEventListener(e, onChange);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('ended', onEnded);
      for (const e of events) v.removeEventListener(e, onChange);
      unfollow(media);
    };
  }, [anchor]);
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 10, backgroundColor: '#000' }, fit ? fitBox(ratio, fit, { width: fit, height: fit * 0.75 }) : null, style]}>
      {createElement('video', {
        ref,
        onLoadedMetadata: (e: { currentTarget: HTMLVideoElement }) => { const v = e.currentTarget; if (v.videoHeight) noteAspect(uri, v.videoWidth / v.videoHeight); },
        src: `${uri}#t=0.1`,
        controls: true,
        playsInline: true,
        preload: 'metadata',
        style: { width: '100%', height: '100%', display: 'block', objectFit: 'contain' },
      })}
    </View>
  );
}
