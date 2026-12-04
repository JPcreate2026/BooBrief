import type { AudioCapture, Echo, MeetingMinutes, RawSegment, TranscriptLine } from '../types';

/**
 * Extension points for later phases. Phase 1 ships simulated implementations only
 * (see simulated.ts). Real implementations must stay local-first: no network calls
 * with meeting data.
 */
export interface AudioRecorder {
  readonly kind: 'simulated' | 'microphone';
  start(): Promise<void>;
  stop(): Promise<AudioCapture>;
  /** Stops any capture immediately, releases the device and drops buffered audio. Safe to call twice. */
  dispose?(): void;
}

/**
 * Returns either one list (text input: display and content are the same) or two views (audio):
 * `lines` for display, split at speaker changes, and `content` with complete chronological
 * sentences for extraction. Content must never depend on speaker attribution (Phase 4.1).
 */
export interface TranscriptViews {
  lines: RawSegment[];
  content: RawSegment[];
}
export interface Transcriber {
  transcribe(capture: AudioCapture): Promise<RawSegment[] | TranscriptViews>;
}

export interface Diarizer {
  /** Assigns anonymous Echo ids to segments. */
  assignEchoes(segments: RawSegment[]): Promise<{ echoes: Echo[]; lines: TranscriptLine[] }>;
}

export interface Summarizer {
  summarize(lines: TranscriptLine[], echoes: Echo[]): Promise<MeetingMinutes>;
}

export interface MeetingServices {
  recorder: AudioRecorder;
  transcriber: Transcriber;
  diarizer: Diarizer;
  summarizer: Summarizer;
}
