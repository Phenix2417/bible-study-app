// Recording a voice message on phones: expo-audio's recorder (an .m4a file in the app's cache).
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useEffect, useState } from 'react';

export type Take = { uri: string; blob: Blob | null; type: string; secs: number };

export function useVoiceRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const status = useAudioRecorderState(recorder, 200);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    requestRecordingPermissionsAsync()
      .then((p) => setAllowed(p.granted))
      .catch(() => setAllowed(false));
    return () => {
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
  }, []);
  const secs = (status.durationMillis || 0) / 1000;
  return {
    allowed,
    recording: status.isRecording,
    secs,
    start: async () => {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    },
    stop: async (): Promise<Take | null> => {
      const d = secs;
      try {
        await recorder.stop();
      } catch {
        /* already stopped */
      }
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      return recorder.uri ? { uri: recorder.uri, blob: null, type: 'audio/mp4', secs: d } : null;
    },
  };
}
