// Recording to send in chat (public/app.js recordSheet): a voice message of up to a minute, played back before it's
// sent or recorded again. A video, up to a minute too: with the phone's camera (expo-image-picker), or in a browser
// with the page's own recorder.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { clock } from './format';
import { SheetActions, SheetTitle, openSheet } from './overlay';
import { FilledBtn, RoundBtn, T, TextBtn, Icon } from './ui';
import { useVoiceRecorder, type Take } from './platform/recorder';
import { toast } from './store';
import type { PickedFile } from './upload';

const LIMIT = 60;
const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

/** A finished voice recording as a file to send. (On phones the recording is a file: it's read when it's sent.) */
export async function takeToFile(take: Take): Promise<PickedFile> {
  const blob = take.blob || (await (await fetch(take.uri)).blob());
  const type = blob.type || take.type || (Platform.OS === 'web' ? 'audio/webm' : 'audio/mp4');
  const ext = /mp4|m4a|aac/.test(type) || /\.m4a$/i.test(take.uri) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /webm/.test(type) ? 'webm' : 'm4a';
  return { uri: take.uri, file: blob, name: `voice-${stamp()}.${ext}`, type, size: blob.size, duration: take.secs };
}

export function recordVoice(onSend: (f: PickedFile) => void) {
  openSheet((close) => <VoiceRecorder close={close} onSend={(f) => { close(); onSend(f); }} />, { label: 'Voice message' });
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
      onSend(await takeToFile(take));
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
    <>
      <SheetTitle>{t('Voice message')}</SheetTitle>
      <View style={[styles.stage, { backgroundColor: c.surface }]}>
        {take && !recording ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t(playing ? 'Pause' : 'Play')} onPress={playBack} style={[styles.playBack, { backgroundColor: c.card }]}>
            <Icon name={playing ? 'pause' : 'play'} size={26} color={c.text} />
            <T style={{ color: c.text, fontSize: 14, fontVariant: ['tabular-nums'] }}>{clock(take.secs)}</T>
          </Pressable>
        ) : (
          <Icon name="mic" size={40} color={c.muted} />
        )}
      </View>
      <T style={[styles.hint, { color: c.muted }]}>{t(hint)}</T>
      <View style={styles.controls}>
        <View style={styles.side} />
        <View style={styles.center}>
          <T style={[styles.clock, { color: c.muted }]}>{`${clock(take && !recording ? take.secs : secs)} / ${clock(LIMIT)}`}</T>
          {!take || recording ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(recording ? 'Stop' : 'Record')}
              disabled={allowed === false}
              onPress={recording ? stop : start}
              style={[styles.recBtn, { borderColor: c.border, opacity: allowed === false ? 0.4 : 1 }]}>
              <View style={[recording ? styles.recStop : styles.recDot]} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.side} />
      </View>
      <SheetActions left={take && !recording ? <TextBtn label={t('Record again')} onPress={start} /> : null}>
        {take && !recording ? <FilledBtn label={t('Send')} onPress={send} /> : null}
      </SheetActions>
    </>
  );
}

/**
 * Record a video with the camera (up to a minute), then send it: on phones the system camera; in a browser, the
 * page's own recorder (as public/app.js recordSheet: the camera live, front or back, played back before it's sent).
 */
export async function recordVideo(onSend: (f: PickedFile) => void) {
  if (Platform.OS === 'web') {
    if (!(globalThis as any).navigator?.mediaDevices?.getUserMedia || typeof (globalThis as any).MediaRecorder === 'undefined') return toast("This browser can't record here.");
    openSheet((close) => <WebVideoRecorder close={close} onSend={(f) => { close(); onSend(f); }} />, { label: 'Record video' });
    return;
  }
  try {
    const cam = await ImagePicker.requestCameraPermissionsAsync();
    if (!cam.granted) return toast('Allow the camera and microphone for this app to record.');
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: LIMIT, quality: 1 });
    if (r.canceled) return;
    for (const a of r.assets) onSend(pickedFromAsset(a, `video-${stamp()}.mp4`));
  } catch {
    toast("Couldn't start recording on this device.");
  }
}

// The browser's recorder for a video (with sound): the camera live (mirrored for the front one), a red button to start
// and stop, up to a minute; then it plays back, to send or record again.
function WebVideoRecorder({ onSend, close }: { onSend: (f: PickedFile) => void; close: () => void }) {
  useLang();
  const { height: winH } = useWindowDimensions(); // (max-height: 52vh)
  const c = useColors();
  const live = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<'live' | 'recording' | 'review'>('live');
  const [problem, setProblem] = useState('');
  const [secs, setSecs] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; url: string; secs: number } | null>(null);
  const stopDevice = () => {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
  };
  const openDevice = async (face = facing) => {
    stopDevice();
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: face, width: { ideal: 720 }, height: { ideal: 720 } } });
      setProblem('');
      if (live.current) {
        live.current.srcObject = stream.current;
        live.current.play?.().catch(() => {});
      }
    } catch (e: any) {
      setProblem(e?.name === 'NotAllowedError' ? 'Allow the camera and microphone for this site to record.' : "Couldn't start recording on this device.");
    }
  };
  useEffect(() => {
    openDevice();
    return () => {
      if (ticker.current) clearInterval(ticker.current);
      if (rec.current && rec.current.state !== 'inactive') {
        rec.current.onstop = null;
        rec.current.stop();
      }
      stopDevice();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => void (take && URL.revokeObjectURL(take.url)), [take]);
  const stop = () => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  };
  const start = () => {
    if (!stream.current) return;
    const mime = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find((x) => (MediaRecorder as any).isTypeSupported?.(x)) || '';
    chunks.current = [];
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(stream.current, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000, videoBitsPerSecond: 1200000 });
    } catch {
      r = new MediaRecorder(stream.current);
    }
    r.ondataavailable = (e) => {
      if (e.data?.size) chunks.current.push(e.data);
    };
    r.onstop = () => {
      if (ticker.current) clearInterval(ticker.current);
      const blob = new Blob(chunks.current, { type: (r.mimeType || mime || 'video/webm').split(';')[0] });
      stopDevice();
      setTake({ blob, url: URL.createObjectURL(blob), secs: Math.max(1, Math.round(((Date.now() - started.current) / 1000) * 10) / 10) });
      setPhase('review');
    };
    rec.current = r;
    r.start(1000);
    started.current = Date.now();
    setSecs(0);
    setPhase('recording');
    ticker.current = setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setSecs(s);
      if (s >= LIMIT) stop();
    }, 200);
  };
  const again = async () => {
    setTake(null);
    setSecs(0);
    setPhase('live');
    await openDevice();
  };
  const flip = async () => {
    const face = facing === 'user' ? 'environment' : 'user';
    setFacing(face);
    await openDevice(face);
  };
  const send = () => {
    if (!take) return;
    const type = take.blob.type;
    const ext = /mp4/.test(type) ? 'mp4' : /ogg/.test(type) ? 'ogg' : 'webm';
    const name = `video-${stamp()}.${ext}`;
    const file = new File([take.blob], name, { type });
    onSend({ uri: take.url, file, name, type, size: file.size, duration: take.secs });
  };
  const hint = problem || (phase === 'recording' ? 'Recording… tap again to stop.' : phase === 'review' ? 'Play it back, then send it or record again.' : 'Tap the red button to record (up to 1 minute).');
  const videoStyle = { width: '100%', height: '100%', objectFit: 'cover', display: 'block', background: '#000' } as const;
  return (
    <>
      <SheetTitle>{t('Record video')}</SheetTitle>
      <View style={[styles.videoStage, { maxHeight: winH * 0.52 }]}>
        {phase === 'review' && take
          ? createElement('video', { key: 'review', src: take.url, controls: true, playsInline: true, style: { ...videoStyle, objectFit: 'contain' } })
          : createElement('video', { key: 'live', ref: live, autoPlay: true, muted: true, playsInline: true, style: { ...videoStyle, transform: facing === 'user' ? 'scaleX(-1)' : undefined } })}
      </View>
      <T style={[styles.hint, { color: c.muted }]}>{t(hint)}</T>
      <View style={styles.controls}>
        <View style={styles.side}>
          {phase === 'live' ? (
            <RoundBtn icon="flipCamera" label="Switch camera" onPress={flip} bare style={{ backgroundColor: c.surface }} />
          ) : null}
        </View>
        <View style={styles.center}>
          <T style={[styles.clock, { color: c.muted }]}>{`${clock(phase === 'review' && take ? take.secs : secs)} / ${clock(LIMIT)}`}</T>
          {phase !== 'review' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(phase === 'recording' ? 'Stop' : 'Record')}
              disabled={!!problem}
              onPress={phase === 'recording' ? stop : start}
              style={[styles.recBtn, { borderColor: c.border, opacity: problem ? 0.4 : 1 }]}>
              <View style={[phase === 'recording' ? styles.recStop : styles.recDot]} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.side} />
      </View>
      <SheetActions left={phase === 'review' ? <TextBtn label={t('Record again')} onPress={again} /> : null}>
        {phase === 'review' ? <FilledBtn label={t('Send')} onPress={send} /> : null}
      </SheetActions>
    </>
  );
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

// (styles.css .rec-*)
const styles = StyleSheet.create({
  stage: { height: 120, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  videoStage: { width: '100%', aspectRatio: 3 / 4, alignSelf: 'center', borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' },
  playBack: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 24 },
  hint: { textAlign: 'center', fontSize: 14, marginTop: 10 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  side: { width: 44, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: 6 },
  clock: { fontSize: 14, fontVariant: ['tabular-nums'] },
  recBtn: { width: 68, height: 68, borderRadius: 34, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#e5373a' },
  recStop: { width: 26, height: 26, borderRadius: 6, backgroundColor: '#e5373a' },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
