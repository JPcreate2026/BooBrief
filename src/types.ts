export type GhostState = 'idle' | 'listening' | 'processing' | 'completed' | 'error';

/** Session-only speaker pseudonym ("Echo N"). Never linked to a person or to other sessions. */
export interface Echo {
  id: string;
  label: string; // e.g. "Echo 1"
  color: string;
}

export interface RawSegment {
  /** Milliseconds from start. Absent when the source has no timestamps (never invented). */
  startMs?: number;
  /** Original speaker tag from the source, used only to group turns. Never displayed or stored. */
  speaker?: string;
  text: string;
  /** Heuristic speaker-attribution share 0..1 from audio diarization (not a calibrated confidence). Absent for text input. */
  attribution?: number;
}

export interface TranscriptLine extends RawSegment {
  echoId: string;
}

/**
 * proposed: someone asked, nobody accepted. open: the task is clear but the room did not assign it (needs an owner).
 * accepted: someone committed, or accepted a request. An accepted task still lacks an owner when attribution is uncertain.
 */
export type TaskStatus = 'proposed' | 'open' | 'accepted';
export interface ActionItem {
  status: TaskStatus;
  text: string;
  /** null when the conversation does not establish an owner. */
  echoId: string | null;
  /** null when the conversation does not state a deadline. */
  due: string | null;
}

export interface MeetingMinutes {
  title: string;
  /** Where the minutes came from, shown in the UI. */
  method: 'rule-based' | 'local-model';
  summary: string[];
  decisions: string[];
  actions: ActionItem[];
  /** Requests nobody accepted. Not counted as action items. */
  proposals: ActionItem[];
}

export interface AudioCapture {
  source: 'simulated' | 'microphone';
  durationMs: number;
  /** Recorded audio, held in memory only. Present for microphone captures. */
  audio?: Blob;
  mimeType?: string;
  bytes?: number;
}

export interface MeetingResult {
  echoes: Echo[];
  /** Display view (Echoes tab, export): split at speaker changes. */
  lines: TranscriptLine[];
  /** Content view used for extraction: complete chronological sentences. Same as `lines` for text input. */
  content?: TranscriptLine[];
  minutes: MeetingMinutes;
}
