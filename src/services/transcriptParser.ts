import type { RawSegment } from '../types';

export const MAX_TRANSCRIPT_CHARS = 20000;

// "[00:42] Speaker A: text", "00:42 Speaker A: text", "Speaker A: text"
const LINE = /^\s*(?:\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s+)?([A-Za-z][\w .'-]{0,30}?)\s*:\s+(\S.*)$/;
const TIME_ONLY = /^\s*\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s+(\S.*)$/;

function toMs(a: string, b: string, c?: string): number {
  return c !== undefined ? ((+a * 60 + +b) * 60 + +c) * 1000 : (+a * 60 + +b) * 1000;
}

/**
 * Parses synthetic transcript text into speaker turns. Lines without a speaker tag continue
 * the previous turn. Timestamps are kept only when present in the source. Consecutive lines
 * from the same speaker stay separate turns when each carries its own tag.
 */
export function parseTranscript(text: string): RawSegment[] {
  const out: RawSegment[] = [];
  for (const raw of text.slice(0, MAX_TRANSCRIPT_CHARS).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const m = LINE.exec(raw);
    if (m) {
      const seg: RawSegment = { speaker: m[4].trim(), text: m[5].trim() };
      if (m[1] !== undefined) seg.startMs = toMs(m[1], m[2], m[3]);
      out.push(seg);
      continue;
    }
    const prev = out[out.length - 1];
    const t = TIME_ONLY.exec(raw);
    if (t) {
      out.push({ startMs: toMs(t[1], t[2], t[3]), text: t[4].trim() });
    } else if (prev) {
      prev.text += ' ' + raw.trim();
    } else {
      out.push({ text: raw.trim() });
    }
  }
  return out;
}
