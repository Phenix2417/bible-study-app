// WeChat's "Hold to talk" (按住 说话): in voice mode the box to write in becomes a button. Hold it to record, let go
// to send; slide up off it to cancel. Up to a minute (sent by itself then); under a second isn't sent.
import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, View } from 'react-native';

import { getLang, t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { useVoiceRecorder } from './platform/recorder';
import { takeToFile } from './record';
import { toast } from './store';
import { Icon, T } from './ui';
import type { PickedFile } from './upload';

const LIMIT = 60;
const CANCEL_DY = -70; // (slid this far up: let go to cancel)

export type TalkState = { secs: number; cancel: boolean } | null;

export function HoldToTalk({ onSend, onState, height }: { onSend: (f: PickedFile) => void; onState: (s: TalkState) => void; height: number }) {
  useLang();
  const c = useColors();
  const rec = useVoiceRecorder();
  const [holding, setHolding] = useState(false);
  const [cancel, setCancel] = useState(false);
  const want = useRef(false); // (still held: a release before recording got going stops it at once)
  const cancelRef = useRef(false);
  const recRef = useRef(rec);
  recRef.current = rec;
  const busy = useRef(false);

  const finish = async (drop: boolean) => {
    want.current = false;
    setHolding(false);
    setCancel(false);
    onState(null);
    if (!recRef.current.recording && !busy.current) return;
    const take = await recRef.current.stop().catch(() => null);
    busy.current = false;
    if (drop || !take) return;
    if (take.secs < 1) return toast('Too short to send');
    try {
      onSend(await takeToFile({ ...take, secs: Math.round(take.secs * 10) / 10 }));
    } catch {
      toast("Couldn't start recording on this device.");
    }
  };
  const begin = async () => {
    want.current = true;
    cancelRef.current = false;
    setHolding(true);
    onState({ secs: 0, cancel: false });
    if (recRef.current.allowed === false) {
      finish(true);
      return toast(Platform.OS === 'web' ? 'Allow the microphone for this site to record.' : 'Allow the microphone for this app to record.');
    }
    try {
      busy.current = true;
      await recRef.current.start();
      if (!want.current) finish(true); // (let go while it was starting)
    } catch {
      busy.current = false;
      finish(true);
      toast("Couldn't start recording on this device.");
    }
  };
  // The time, and a minute's limit.
  useEffect(() => {
    if (!holding) return;
    onState({ secs: rec.secs, cancel });
    if (rec.recording && rec.secs >= LIMIT) finish(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.secs, holding, cancel, rec.recording]);
  useEffect(() => () => { if (want.current) recRef.current.stop().catch(() => {}); }, []);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { begin(); },
      onPanResponderMove: (_e, g) => {
        const off = g.dy < CANCEL_DY;
        if (off !== cancelRef.current) {
          cancelRef.current = off;
          setCancel(off);
        }
      },
      onPanResponderRelease: () => { finish(cancelRef.current); },
      onPanResponderTerminate: () => { finish(true); },
    }),
  ).current;

  const zh = getLang() === 'zh';
  return (
    <View
      testID="hold-to-talk"
      accessibilityRole="button"
      accessibilityLabel={t('Hold to talk')}
      {...pan.panHandlers}
      {...(Platform.OS === 'web' ? ({ onContextMenu: (e: any) => e.preventDefault() } as any) : {})}
      style={[
        styles.btn,
        { height, backgroundColor: holding ? c.surface : c.card, borderColor: c.border },
        Platform.OS === 'web' && ({ userSelect: 'none', touchAction: 'none', cursor: 'pointer' } as any),
      ]}>
      <T style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{holding ? (zh ? '松开 发送' : 'Release to send') : zh ? '按住 说话' : 'Hold to talk'}</T>
    </View>
  );
}

/** What shows over the conversation while talking: the time, and whether letting go will send or cancel. */
export function TalkOverlay({ state }: { state: TalkState }) {
  const zh = getLang() === 'zh';
  if (!state) return null;
  const m = Math.floor(state.secs / 60), s = Math.floor(state.secs % 60);
  return (
    <View pointerEvents="none" style={styles.overlay}>
      <View testID="talk-overlay" style={[styles.card, { backgroundColor: state.cancel ? 'rgba(186,26,26,0.92)' : 'rgba(0,0,0,0.72)' }]}>
        <Icon name={state.cancel ? 'undo' : 'mic'} size={44} color="#ffffff" />
        <T style={{ color: '#ffffff', fontSize: 22, fontVariant: ['tabular-nums'] }}>{`${m}:${String(s).padStart(2, '0')}`}</T>
        <T style={{ color: '#ffffff', fontSize: 13, textAlign: 'center' }}>
          {state.cancel ? (zh ? '松开手指，取消发送' : 'Release to cancel') : zh ? '手指上滑，取消发送' : 'Slide up to cancel'}
        </T>
        {state.secs >= LIMIT - 10 ? <T style={{ color: '#ffffff', fontSize: 12 }}>{zh ? `还可以说 ${Math.max(0, Math.ceil(LIMIT - state.secs))} 秒` : `${Math.max(0, Math.ceil(LIMIT - state.secs))}s left`}</T> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flex: 1, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  card: { width: 170, minHeight: 170, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 },
});
