import type { AudioCapture } from '../types';
import type { AudioRecorder } from './interfaces';

/**
 * Phase 2: real local microphone capture using built-in browser APIs only
 * (getUserMedia, Web Audio AnalyserNode, MediaRecorder). Audio chunks stay in memory,
 * are never written to disk and never leave the renderer. No transcription happens here.
 */
export type MicStatus = 'off' | 'requesting' | 'live' | 'released' | 'blocked' | 'error';

export interface MicCallbacks {
  onLevel(level: number): void; // 0..1
  onStatus(status: MicStatus, detail?: string): void;
}

/** Plain-language reason for a failed microphone start (shown in the UI). */
export function micErrorText(e: unknown): string {
  const name = (e as DOMException)?.name;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. Connect one, or switch Input to Simulated.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone is busy or unavailable. Close other apps using it, or switch Input to Simulated.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access was blocked. Allow it for this session, or switch Input to Simulated.';
  return (e as Error)?.message || 'The microphone could not be started.';
}

export function createMicrophoneRecorder(cb: MicCallbacks): AudioRecorder & { dispose(): void } {
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let rec: MediaRecorder | null = null;
  let meter = 0;
  let chunks: Blob[] = [];
  let startedAt = 0;

  const release = () => {
    window.clearInterval(meter);
    meter = 0;
    stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    stream = null;
    void ctx?.close().catch(() => undefined);
    ctx = null;
    cb.onLevel(0);
  };

  const dispose = () => {
    const r = rec;
    rec = null;
    if (r && r.state !== 'inactive') {
      r.ondataavailable = null;
      r.stop();
    }
    chunks = [];
    const wasActive = !!stream;
    release();
    if (wasActive) cb.onStatus('released');
  };

  return {
    kind: 'microphone',
    dispose,

    async start() {
      if (stream) throw new Error('Microphone already in use');
      cb.onStatus('requesting');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: false,
        });
      } catch (e) {
        const name = (e as DOMException)?.name;
        cb.onStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : 'error', micErrorText(e));
        throw e;
      }
      try {
        const s = stream;
        s.getAudioTracks().forEach((t) => {
          t.onended = () => {
            dispose();
            cb.onStatus('error', 'Microphone disconnected');
          };
        });

        // Level meter: RMS of the time-domain signal, sampled ~16x per second.
        ctx = new AudioContext();
        void ctx.resume();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        meter = window.setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          cb.onLevel(Math.min(1, Math.sqrt(Math.sqrt(sum / buf.length)) * 1.6));
        }, 60);

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
        rec = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
        chunks = [];
        rec.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        rec.start(1000);
        startedAt = Date.now();
        cb.onStatus('live');
      } catch (e) {
        dispose();
        cb.onStatus('error', (e as Error)?.message);
        throw e;
      }
    },

    async stop(): Promise<AudioCapture> {
      const r = rec;
      rec = null;
      const durationMs = startedAt ? Date.now() - startedAt : 0;
      if (r && r.state !== 'inactive') {
        await new Promise<void>((done) => {
          const t = window.setTimeout(done, 2000); // never hang if onstop does not fire
          r.onstop = () => {
            window.clearTimeout(t);
            done();
          };
          r.stop();
        });
      }
      release();
      cb.onStatus('released');
      const mimeType = r?.mimeType || 'audio/webm';
      const audio = new Blob(chunks, { type: mimeType });
      chunks = [];
      return { source: 'microphone', durationMs, audio, mimeType, bytes: audio.size };
    },
  };
}
