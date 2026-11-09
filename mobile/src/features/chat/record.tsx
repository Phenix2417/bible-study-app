// Recording to send in chat (public/app.js recordSheet): a voice message of up to a minute, played back before it's
// sent or recorded again. A video is recorded with the phone's camera (expo-image-picker), up to a minute too.
import Ionicons from '@expo/vector-icons/Ionicons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/ui';
import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { clock } from './format';
import { Muted, SheetTitle, openSheet } from './overlay';
import { useVoiceRecorder, type Take } from './platform/recorder';
import { toast } from './store';
import type { PickedFile } from './upload';

const LIMIT = 60;
const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

export function recordVoice(onSend: (f: PickedFile) => void) {
  openSheet((close) => <VoiceRecorder close={close} onSend={(f) => { close(); onSend(f); }} />, { scroll: false });
}

function VoiceRecorder({ onSend, close }: { onSend: (f: PickedFile) => void; close: () => void }) {
  useLang();
  const c = useColors();
  const rec = useVoiceRecorder();
  const { allowed, secs } = rec;
  const [take, setTake] = useState<Take | null>(null);
  const [playing, setPlaying] = useState(false);
  const player = useRef<AudioPlayer | null>(null);

  useEffect(() => () => player.current?.remove(), []);
  // Up to a minute.
  useEffect(() => {
    if (rec.recording && secs >= LIMIT) stop();
  });

  const start = async () => {
    try {
      player.current?.remove();
      player.current = null;
      setPlaying(false);
      setTake(null);
      await rec.start();
    } catch {
      toast("Couldn't start recording on this device.");
    }
  };
  async function stop() {
    const tk = await rec.stop();
    if (tk) setTake({ ...tk, secs: Math.max(1, Math.round(tk.secs * 10) / 10) });
  }
  const playBack = () => {
    if (!take) return;
    if (!player.current) {
      player.current = createAudioPlayer({ uri: take.uri });
      player.current.addListener('playbackStatusUpdate', (s) => {
        if (s.didJustFinish) setPlaying(false);
      });
    }
    if (playing) {
      player.current.pause();
      setPlaying(false);
    } else {
      player.current.seekTo(0).catch(() => {});
      player.current.play();
      setPlaying(true);
    }
  };
  const send = async () => {
    if (!take) return;
    player.current?.pause();
    try {
      // (On phones the recording is a file: it's read when it's sent.)
      const blob = take.blob || (await (await fetch(take.uri)).blob());
      const type = blob.type || take.type || (Platform.OS === 'web' ? 'audio/webm' : 'audio/mp4');
      const ext = /mp4|m4a|aac/.test(type) || /\.m4a$/i.test(take.uri) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /webm/.test(type) ? 'webm' : 'm4a';
      onSend({ uri: take.uri, file: blob, name: `voice-${stamp()}.${ext}`, type, size: blob.size, duration: take.secs });
    } catch {
      toast("Couldn't start recording on this device.");
    }
  };

  const recording = rec.recording;
  const hint = allowed === false
    ? Platform.OS === 'web' ? 'Allow the microphone for this site to record.' : 'Allow the microphone for this app to record.'
    : recording ? 'Recording… tap again to stop.'
      : take ? 'Play it back, then send it or record again.'
        : 'Tap the red button to record a voice message (up to 1 minute).';
  return (
    <View style={{ gap: 14 }}>
      <SheetTitle>{t('Voice message')}</SheetTitle>
      <View style={[styles.stage, { backgroundColor: c.surface }]}>
        <Ionicons name="mic" size={46} color={recording ? c.danger : c.muted} />
      </View>
      <Muted style={{ textAlign: 'center' }}>{t(hint)}</Muted>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Text style={{ color: c.text, fontVariant: ['tabular-nums'] }}>
          {clock(take && !recording ? take.secs : secs)} / {clock(LIMIT)}
        </Text>
        {!take || recording ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(recording ? 'Stop' : 'Record')}
            disabled={allowed === false}
            onPress={recording ? stop : start}
            style={[styles.recBtn, { borderColor: c.text, opacity: allowed === false ? 0.4 : 1 }]}>
            <View style={[recording ? styles.recStop : styles.recDot, { backgroundColor: '#e53935' }]} />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={t(playing ? 'Pause' : 'Play')} onPress={playBack} style={[styles.recBtn, { borderColor: c.text }]}>
            <Ionicons name={playing ? 'pause' : 'play'} size={30} color={c.text} />
          </Pressable>
        )}
      </View>
      <View style={styles.actions}>
        {take && !recording ? <Button label={t('Record again')} variant="plain" onPress={start} /> : <Button label={t('Cancel')} variant="plain" onPress={close} />}
        <View style={{ flex: 1 }} />
        {take && !recording ? <Button label={t('Send')} onPress={send} /> : null}
      </View>
    </View>
  );
}

/** Record a video with the camera (up to a minute), then send it. */
export async function recordVideo(onSend: (f: PickedFile) => void) {
  try {
    if (Platform.OS !== 'web') {
      const cam = await ImagePicker.requestCameraPermissionsAsync();
      if (!cam.granted) return toast('Allow the camera and microphone for this app to record.');
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: LIMIT, quality: 1 });
    if (r.canceled) return;
    for (const a of r.assets) onSend(pickedFromAsset(a, `video-${stamp()}.mp4`));
  } catch {
    toast("Couldn't start recording on this device.");
  }
}

export function pickedFromAsset(a: ImagePicker.ImagePickerAsset, fallbackName: string): PickedFile {
  const type = a.mimeType || (a.type === 'video' ? 'video/mp4' : 'image/jpeg');
  return {
    uri: a.uri,
    file: (a as any).file || null,
    name: a.fileName || (a as any).file?.name || fallbackName,
    type,
    size: a.fileSize || (a as any).file?.size || 1,
    duration: a.duration ? Math.round(a.duration / 100) / 10 : null,
  };
}

const styles = StyleSheet.create({
  stage: { height: 140, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  recBtn: { width: 68, height: 68, borderRadius: 34, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 50, height: 50, borderRadius: 25 },
  recStop: { width: 26, height: 26, borderRadius: 5 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
