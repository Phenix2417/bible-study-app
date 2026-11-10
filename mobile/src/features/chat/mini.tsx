// The chat's mini player (public/app.js "mini"): while a video or a voice message in the conversation is playing and is
// scrolled partly or wholly out of sight, a small player stays at the bottom of the messages — play/pause, a bar to
// drag, the time, a button back to it in the chat, and ×. The last one to start playing is the one it follows.
// Players say what they're doing through a Media handle: follow() when they start, changed() as they go, unfollow()
// when they end or go away.
import { useEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { FilledIcon, Icon, T } from './ui';
import { clock } from './format';

export type Media = {
  /** The message it's in. */
  anchor: number;
  kind: 'video' | 'audio';
  play: () => void;
  pause: () => void;
  seek: (sec: number) => void;
  playing: () => boolean;
  time: () => number;
  duration: () => number;
};

let followed: { media: Media | null; n: number } = { media: null, n: 0 };
const listeners = new Set<() => void>();
const emit = () => {
  followed = { media: followed.media, n: followed.n + 1 };
  listeners.forEach((f) => f());
};
/** A player started: the mini player follows it. */
export function follow(m: Media) {
  if (followed.media === m) return emit();
  followed = { media: m, n: followed.n };
  emit();
}
/** A player ended, or went away: the mini player stops following it. */
export function unfollow(m: Media) {
  if (followed.media !== m) return;
  followed = { media: null, n: followed.n };
  emit();
}
/** A player's time or state changed. */
export function changed(m: Media) {
  if (followed.media === m) emit();
}
const useFollowed = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => followed,
    () => followed,
  );

/**
 * The mini player, at the bottom of a conversation's messages. isOut(anchor, ownHeight): is that message out of sight
 * (null: not in this chat); check: set to a function the conversation calls when it's scrolled; onShow: back to it;
 * onVisible: it showed or went (and how tall it is).
 */
export function MiniPlayer({
  isOut,
  check,
  onShow,
  onVisible,
}: {
  isOut: (anchor: number, ownHeight: number) => boolean | null;
  check: MutableRefObject<() => void>;
  onShow: (anchor: number) => void;
  onVisible?: (on: boolean, height: number) => void;
}) {
  useLang();
  const c = useColors();
  const { media } = useFollowed();
  const [out, setOut] = useState(false);
  const height = useRef(0);
  const shownRef = useRef(false);
  const recheck = () => {
    const m = followed.media;
    const o = m ? isOut(m.anchor, shownRef.current ? height.current : 0) : false;
    if (o === null && m) return setOut(false);
    setOut(!!o);
  };
  check.current = recheck;
  useEffect(recheck);
  const shown = !!media && out;
  useEffect(() => {
    shownRef.current = shown;
    onVisible?.(shown, height.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  if (!media || !shown) return null;
  const playing = media.playing();
  const dur = media.duration();
  const time = media.time();
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
    <View
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
        onVisible?.(true, height.current);
      }}
      style={styles.bar}>
      <Pressable testID="mini-play" accessibilityRole="button" accessibilityLabel={t(playing ? 'Pause' : 'Play')} hitSlop={8} onPress={() => (playing ? media.pause() : media.play())} style={styles.btn}>
        <Filled name={playing ? 'pause' : 'play'} />
      </Pressable>
      <View style={{ flex: 1, gap: 2 }}>
        <Seek fraction={dur ? time / dur : 0} duration={dur} onSeek={(f) => dur && media.seek(f * dur)} />
        <T style={styles.time}>{`${clock(time)} / ${clock(dur)}`}</T>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Show in chat')} hitSlop={8} onPress={() => onShow(media.anchor)} style={styles.btn}>
        <View style={styles.shadow}><Icon name={media.kind === 'video' ? 'video' : 'mic'} size={28} color="#fff" /></View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Close')}
        hitSlop={8}
        onPress={() => {
          media.pause();
          unfollow(media);
        }}
        style={styles.btn}>
        <View style={styles.shadow}><Icon name="close" size={28} color="#fff" /></View>
      </Pressable>
    </View>
    </View>
  );
}

/** The progress bar: tap or drag along it to go to that point (it moves as you drag; the player goes there on letting go). */
function Seek({ fraction, duration, onSeek }: { fraction: number; duration: number; onSeek: (f: number) => void }) {
  const c = useColors();
  const width = useRef(1);
  const [dragging, setDragging] = useState<number | null>(null);
  const at = (e: GestureResponderEvent) => Math.max(0, Math.min(1, e.nativeEvent.locationX / width.current));
  const f = dragging ?? Math.max(0, Math.min(1, fraction || 0));
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={t('Progress')}
      accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(f * duration) }}
      onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => setDragging(at(e))}
      onResponderMove={(e) => setDragging(at(e))}
      onResponderRelease={(e) => {
        onSeek(at(e));
        setDragging(null);
      }}
      onResponderTerminate={() => setDragging(null)}
      style={styles.seek}>
      <View pointerEvents="none" style={[styles.track, { backgroundColor: 'rgba(255,255,255,0.35)' }]}>
        <View style={{ width: `${f * 100}%`, height: '100%', backgroundColor: '#fff', borderRadius: 2 }} />
      </View>
      <View pointerEvents="none" style={[styles.knob, { left: `${f * 100}%`, backgroundColor: '#fff' }]} />
    </View>
  );
}

/** The play / pause icon, filled (.mini-play .line-icon { fill: currentColor }). */
function Filled({ name }: { name: 'play' | 'pause' }) {
  return (
    <View style={styles.shadow}>
      <FilledIcon name={name} size={28} color="#fff" />
    </View>
  );
}

// (styles.css .mini-player: see-through dark, white controls, over the bottom of the messages)
const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 4, right: 4, bottom: 12 }, // (sticky at the bottom of the list, inside its 12 of padding)
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 14, backgroundColor: 'rgba(20,20,22,0.38)' },
  btn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', paddingBottom: 6.6 }, // (.icon-btn: its icon 28 across)
  shadow: { filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))' } as any,
  time: { color: '#fff', fontSize: 11, opacity: 0.95, fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  seek: { height: 18, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, top: 2 },
});
