// Recorded pronunciations: one plays at a time (expo-audio; streamed, nothing is stored on the device).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';

let current: { player: AudioPlayer; done: (ok: boolean) => void } | null = null;
let modeSet = false;

/** Play a recording; resolves true when it played to the end, false if it couldn't be played or another started. */
export function playUrl(url: string): Promise<boolean> {
  stopAudio();
  if (!modeSet && Platform.OS !== 'web') {
    modeSet = true;
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }
  return new Promise((resolve) => {
    let player: AudioPlayer;
    try {
      player = createAudioPlayer({ uri: url });
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    let started = false;
    const timer = setTimeout(() => finish(false), 15000); // never loaded
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sub.remove();
      try {
        player.remove();
      } catch {
        /* already gone */
      }
      if (current?.player === player) current = null;
      resolve(ok);
    };
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.error) finish(false);
      else if (s.didJustFinish) finish(true);
      else if (s.playing) {
        started = true;
        clearTimeout(timer);
      } else if (started && !s.playing && s.isLoaded && s.duration > 0 && s.currentTime >= s.duration - 0.05) finish(true);
    });
    current = { player, done: finish };
    player.play();
  });
}

export function stopAudio() {
  const c = current;
  current = null;
  if (!c) return;
  try {
    c.player.pause();
  } catch {
    /* already gone */
  }
  c.done(false);
}
