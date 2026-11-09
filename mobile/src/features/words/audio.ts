// Recorded pronunciations: one plays at a time (expo-audio; streamed, nothing is stored on the device).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';

export type Played = 'ended' | 'stopped' | 'failed';
let current: { player: AudioPlayer; done: (r: Played) => void } | null = null;
let modeSet = false;

// Wikimedia Commons recordings are mostly Ogg, which iOS (and Safari) can't play: Commons' own MP3 copy of the file
// instead (upload.wikimedia.org/…/commons/transcoded/a/ab/Name.ogg/Name.ogg.mp3).
let oggOk: boolean | null = null;
function canPlayOgg() {
  if (Platform.OS === 'android') return true;
  if (Platform.OS !== 'web') return false;
  if (oggOk == null) {
    try {
      oggOk = typeof Audio !== 'undefined' && !!new Audio().canPlayType('audio/ogg; codecs="vorbis"');
    } catch {
      oggOk = false;
    }
  }
  return oggOk;
}
export function playableUrl(url: string) {
  const m = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/((?:[0-9a-f])\/(?:[0-9a-f]{2}))\/([^/?#]+\.(?:ogg|oga|opus|flac|wav))$/i.exec(url);
  if (!m || canPlayOgg()) return url;
  return `${m[1]}/transcoded/${m[2]}/${m[3]}/${m[3]}.mp3`;
}

/** Play a recording: 'ended' when it played to the end, 'stopped' when another started, 'failed' if it couldn't play. */
export function playUrl(url: string): Promise<Played> {
  stopAudio();
  url = playableUrl(url);
  if (!modeSet && Platform.OS !== 'web') {
    modeSet = true;
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }
  return new Promise((resolve) => {
    let player: AudioPlayer;
    try {
      player = createAudioPlayer({ uri: url });
    } catch {
      resolve('failed');
      return;
    }
    let settled = false;
    let started = false;
    const timer = setTimeout(() => finish('failed'), 15000); // never loaded
    const finish = (r: Played) => {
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
      resolve(r);
    };
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.error) finish('failed');
      else if (s.didJustFinish) finish('ended');
      else if (s.playing) {
        started = true;
        clearTimeout(timer);
      } else if (started && !s.playing && s.isLoaded && s.duration > 0 && s.currentTime >= s.duration - 0.05) finish('ended');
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
  c.done('stopped');
}
