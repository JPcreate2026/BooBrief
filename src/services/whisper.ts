import type { AudioCapture, RawSegment } from '../types';
import type { Transcriber, TranscriptViews } from './interfaces';
import { fixBrandName } from './normalize';
import { MIN_VOICED_MS, STT_RATE, encodeWav, voicedMs } from './wavEncode';

/**
 * Transcriber for microphone input (Phases 3-4): converts the in-memory WebM/Opus recording
 * to 16 kHz mono WAV with built-in Web Audio APIs, then asks the main process to run local
 * whisper.cpp and, optionally, sherpa-onnx speaker diarization on the same audio.
 * Segments carry real timestamps. A `speaker` tag is set only where attribution passed the
 * alignment heuristics; the rule-based diarizer then maps tags to session-only Echo labels.
 */
export type SttPhase = 'converting' | 'transcribing' | 'diarizing';
export type SttErrorKind = 'empty' | 'cancelled' | 'unavailable' | 'failed';

export class SttError extends Error {
  constructor(
    readonly kind: SttErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export type DiarizationInfo = SttDiarizationInfo;

export interface WhisperTranscriber extends Transcriber {
  cancel(): void;
  readonly elapsedMs: number;
  readonly diarization: DiarizationInfo | null;
}

async function toMono16k(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void ctx.close();
  }
  const frames = Math.ceil(decoded.duration * STT_RATE);
  if (frames <= 0) return new Float32Array(0);
  const off = new OfflineAudioContext(1, frames, STT_RATE); // resamples and down-mixes to mono
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

export function createWhisperTranscriber(cb: {
  onPhase(p: SttPhase, pct: number): void;
  /** 0 = Auto; 1..8 expected speakers; null = do not separate speakers. */
  speakers: number | null;
}): WhisperTranscriber {
  let cancelled = false;
  let elapsedMs = 0;
  let diarization: DiarizationInfo | null = null;
  return {
    get elapsedMs() {
      return elapsedMs;
    },
    get diarization() {
      return diarization;
    },
    cancel() {
      cancelled = true;
      window.boo?.cancelTranscribe();
    },
    async transcribe(capture: AudioCapture): Promise<TranscriptViews> {
      if (!capture.audio || capture.audio.size === 0) throw new SttError('empty', 'The recording is empty.');
      cb.onPhase('converting', 0);
      let samples: Float32Array;
      try {
        samples = await toMono16k(capture.audio);
      } catch {
        throw new SttError('failed', 'The recording could not be decoded.');
      }
      if (cancelled) throw new SttError('cancelled', 'Cancelled');
      if (samples.length < STT_RATE / 2) throw new SttError('empty', 'The recording is too short to transcribe.');
      if (voicedMs(samples) < MIN_VOICED_MS) return { lines: [], content: [] }; // silence: nothing to transcribe, nothing invented
      const api = window.boo;
      if (!api) throw new SttError('unavailable', 'Transcription bridge unavailable.');
      cb.onPhase('transcribing', 0);
      const off = api.onTranscribeProgress((pct, phase) => cb.onPhase(phase, pct));
      try {
        const r = await api.transcribe(encodeWav(samples), { diarize: cb.speakers !== null, speakers: cb.speakers ?? 0 });
        if (!r.ok) throw new SttError(r.kind === 'cancelled' ? 'cancelled' : r.kind === 'unavailable' ? 'unavailable' : 'failed', r.message);
        elapsedMs = r.elapsedMs;
        diarization = r.diarization;
        const toRaw = (s: (typeof r.segments)[number]): RawSegment => ({
          startMs: s.startMs,
          text: fixBrandName(s.text),
          attribution: s.attribution,
          ...(s.speaker ? { speaker: s.speaker } : {}),
        });
        return { lines: r.segments.map(toRaw), content: r.sentences.map(toRaw) };
      } finally {
        off();
      }
    },
  };
}
