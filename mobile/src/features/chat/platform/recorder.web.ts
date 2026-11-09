// Recording a voice message in the browser: MediaRecorder, as public/app.js recordSheet (the recording is kept as a
// Blob: the page's security policy doesn't let it read back a blob: address with fetch).
import { useEffect, useRef, useState } from 'react';

export type Take = { uri: string; blob: Blob | null; type: string; secs: number };

const pick = (list: string[]) => list.find((t) => (MediaRecorder as any).isTypeSupported?.(t)) || '';

export function useVoiceRecorder() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const url = useRef<string | null>(null);

  const stopDevice = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  const openDevice = async () => {
    stopDevice();
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      setAllowed(true);
      return true;
    } catch {
      setAllowed(false);
      return false;
    }
  };
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') setAllowed(false);
    else openDevice();
    return () => {
      if (ticker.current) clearInterval(ticker.current);
      if (rec.current && rec.current.state !== 'inactive') {
        rec.current.onstop = null;
        rec.current.stop();
      }
      stopDevice();
      if (url.current) URL.revokeObjectURL(url.current);
    };
  }, []);

  return {
    allowed,
    recording,
    secs,
    start: async () => {
      if (!stream.current && !(await openDevice())) throw new Error('no microphone');
      const mime = pick(['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']);
      chunks.current = [];
      try {
        rec.current = new MediaRecorder(stream.current!, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
      } catch {
        rec.current = new MediaRecorder(stream.current!);
      }
      rec.current.ondataavailable = (e) => {
        if (e.data?.size) chunks.current.push(e.data);
      };
      rec.current.start(1000);
      started.current = Date.now();
      setSecs(0);
      setRecording(true);
      ticker.current = setInterval(() => setSecs((Date.now() - started.current) / 1000), 200);
    },
    stop: () =>
      new Promise<Take | null>((resolve) => {
        const r = rec.current;
        if (ticker.current) clearInterval(ticker.current);
        setRecording(false);
        if (!r || r.state === 'inactive') return resolve(null);
        const d = (Date.now() - started.current) / 1000;
        r.onstop = () => {
          const type = (r.mimeType || 'audio/webm').split(';')[0];
          const blob = new Blob(chunks.current, { type });
          stopDevice(); // (opened again for another take)
          if (url.current) URL.revokeObjectURL(url.current);
          url.current = URL.createObjectURL(blob);
          resolve({ uri: url.current, blob, type, secs: d });
        };
        r.stop();
      }),
  };
}
