/**
 * Phase 4: aligns Whisper word timings with sherpa-onnx speaker turns.
 *
 * Reliability here is a HEURISTIC (share of a word's time covered by one speaker's turns),
 * not a calibrated probability. Uncertain or overlapping speech stays unattributed.
 * Minimum durations apply to speaker turns (sherpa --min-duration-on) and to each speaker's
 * accumulated speech (minSpeakerMs), never to individual words.
 */
export interface Word {
  startMs: number;
  endMs: number;
  text: string;
}
export interface Turn {
  startMs: number;
  endMs: number;
  speaker: string;
}
export interface TimedSegment {
  startMs: number;
  endMs: number;
  text: string;
  words: Word[];
  /** 'token': word times from Whisper token timestamps. 'segment': validation failed, whole segment is one unit. */
  timing: 'token' | 'segment';
}
export interface AlignedSegment {
  startMs: number;
  endMs: number;
  text: string;
  /** Session-local cluster tag (e.g. "speaker_01"). Absent when attribution is uncertain. */
  speaker?: string;
  /** Duration-weighted heuristic overlap share, 0..1. Not a confidence score. */
  attribution: number;
}
export interface AlignStats {
  speakers: number;
  attributedMs: number;
  unattributedMs: number;
  overlapWords: number;
  segmentTimingFallbacks: number;
}

export const ALIGN = {
  minSpeakerMs: 2000, // a cluster needs this much accumulated speech to count as an Echo
  minShare: 0.5, // a word needs at least this share of its time inside one speaker's turns
  minMargin: 0.2, // ...and this lead over the second speaker (overlap guard)
  shortWordPadMs: 40, // words shorter than 80 ms are evaluated on an 80 ms window around their midpoint
  filledShare: 0.5, // heuristic share given to uncovered words filled from a nearby turn or identical neighbours
  maxEvalMs: 700, // only the first 700 ms of a word are compared with turns (see attributeWord)
  edgeMs: 700, // an uncovered word may join a turn that ends/starts at most this far away...
  minLineShare: 0.5, // a line gets a speaker only if at least this share of its word time is attributed
};

/** Gap in ms between a word and a turn (0 if they touch or overlap). */
const gapTo = (w: Word, t: Turn) => Math.max(0, t.startMs - w.endMs, w.startMs - t.endMs);

/**
 * Edge extension for words no turn covers (segmentation often trims turn ends by a few hundred ms):
 * the nearest speaker must be within edgeMs and clearly nearer than any other speaker
 * (other >= max(2 x nearest, nearest + 300 ms)). Otherwise the word stays unattributed.
 */
function nearestSpeaker(w: Word, turns: Turn[], o: typeof ALIGN): string | null {
  const best = new Map<string, number>();
  for (const t of turns) best.set(t.speaker, Math.min(best.get(t.speaker) ?? Infinity, gapTo(w, t)));
  const ranked = [...best.entries()].sort((a, b) => a[1] - b[1]);
  if (!ranked.length || ranked[0][1] > o.edgeMs) return null;
  const d1 = ranked[0][1];
  const d2 = ranked[1]?.[1] ?? Infinity;
  return d2 >= Math.max(2 * d1, d1 + 300) ? ranked[0][0] : null;
}

const SPECIAL = /^\[_[A-Z0-9_]+\]$|^<\|.*\|>$/;
const squash = (s: string) => s.replace(/\s+/g, '');

type RawToken = { text?: unknown; offsets?: { from?: unknown; to?: unknown } };

/**
 * Builds words from Whisper `-ojf` tokens. Tokens starting with a space begin a new word;
 * other tokens (sub-words, punctuation) extend the previous word. Falls back to one
 * segment-level unit if offsets are missing, non-numeric, reversed, outside the segment,
 * non-monotonic, or if the rebuilt text does not match the segment text.
 */
export function wordsFromTokens(seg: { startMs: number; endMs: number; text: string }, tokens: RawToken[] | undefined): TimedSegment {
  const text = seg.text.trim();
  const fallback: TimedSegment = { ...seg, text, words: [{ startMs: seg.startMs, endMs: seg.endMs, text }], timing: 'segment' };
  if (!Array.isArray(tokens)) return fallback;
  const tol = 50;
  const words: Word[] = [];
  let prevEnd = seg.startMs;
  for (const t of tokens) {
    const raw = typeof t.text === 'string' ? t.text : '';
    if (!raw.trim() || SPECIAL.test(raw.trim())) continue;
    const f = t.offsets?.from;
    const e = t.offsets?.to;
    if (typeof f !== 'number' || typeof e !== 'number' || !Number.isFinite(f) || !Number.isFinite(e)) return fallback;
    if (e < f || f < seg.startMs - tol || e > seg.endMs + tol || f < prevEnd - tol) return fallback;
    const from = Math.min(Math.max(f, seg.startMs), seg.endMs);
    const to = Math.min(Math.max(e, from), seg.endMs);
    const last = words[words.length - 1];
    if (!last || /^\s/.test(raw)) words.push({ startMs: from, endMs: to, text: raw.trim() });
    else {
      last.text += raw;
      last.endMs = Math.max(last.endMs, to);
    }
    prevEnd = to;
  }
  if (!words.length || squash(words.map((w) => w.text).join('')) !== squash(text)) return fallback;
  return { ...seg, text, words, timing: 'token' };
}

/** Drops clusters whose accumulated speech is below minSpeakerMs, and empty turns. */
export function filterTurns(turns: Turn[], minSpeakerMs = ALIGN.minSpeakerMs): Turn[] {
  const total = new Map<string, number>();
  for (const t of turns) if (t.endMs > t.startMs) total.set(t.speaker, (total.get(t.speaker) ?? 0) + (t.endMs - t.startMs));
  return turns.filter((t) => t.endMs > t.startMs && (total.get(t.speaker) ?? 0) >= minSpeakerMs);
}

interface WordAttr {
  speaker: string | null;
  share: number;
  covered: boolean; // any speaker turn overlaps the word
  conflict: boolean; // two speakers overlap the word
}

export function attributeWord(w: Word, turns: Turn[], o = ALIGN): WordAttr {
  let a = w.startMs;
  // Whisper word starts are reliable, but segment-final words often get end times stretched
  // into the following silence, so only the first maxEvalMs of a word are evaluated.
  let b = Math.min(w.endMs, w.startMs + o.maxEvalMs);
  if (b - a < 2 * o.shortWordPadMs) {
    const mid = (a + b) / 2;
    a = mid - o.shortWordPadMs;
    b = mid + o.shortWordPadMs;
  }
  const dur = b - a;
  const per = new Map<string, number>();
  for (const t of turns) {
    const ov = Math.min(b, t.endMs) - Math.max(a, t.startMs);
    if (ov > 0) per.set(t.speaker, (per.get(t.speaker) ?? 0) + ov);
  }
  const ranked = [...per.entries()].sort((x, y) => y[1] - x[1]);
  const best = (ranked[0]?.[1] ?? 0) / dur;
  const second = (ranked[1]?.[1] ?? 0) / dur;
  const ok = best >= o.minShare && best - second >= o.minMargin;
  return { speaker: ok ? ranked[0][0] : null, share: Math.min(1, best), covered: ranked.length > 0, conflict: ranked.length > 1 && second > 0 };
}

/**
 * Splits each Whisper segment into runs of words with the same attributed speaker.
 * `turns === null` means diarization was unavailable or failed: everything stays unattributed.
 */
type AttributedWord = { w: Word; speaker: string | null; share: number };

/**
 * Content view (Phase 4.1): the chronological Whisper words re-joined into complete sentences,
 * independent of speaker changes. Each sentence gets its dominant attributed speaker only if that
 * speaker covers at least minLineShare of the sentence's word time; `attribution` is that speaker's
 * duration-weighted heuristic share of the whole sentence. Without diarization every sentence is
 * unattributed, but the text is identical.
 */
export function buildSentences(words: AttributedWord[], o = ALIGN): AlignedSegment[] {
  const out: AlignedSegment[] = [];
  const dur = (it: AttributedWord) => Math.max(1, it.w.endMs - it.w.startMs);
  const close = (items: AttributedWord[]) => {
    if (!items.length) return;
    const total = items.reduce((s, it) => s + dur(it), 0);
    const per = new Map<string, number>();
    for (const it of items) if (it.speaker) per.set(it.speaker, (per.get(it.speaker) ?? 0) + dur(it));
    const top = [...per.entries()].sort((a, b) => b[1] - a[1])[0];
    const keep = !!top && top[1] / total >= o.minLineShare;
    const weighted = keep ? items.reduce((s, it) => s + (it.speaker === top[0] ? dur(it) * it.share : 0), 0) : 0;
    out.push({
      startMs: items[0].w.startMs,
      endMs: items[items.length - 1].w.endMs,
      text: items.map((it) => it.w.text).join(' '),
      ...(keep ? { speaker: top[0] } : {}),
      attribution: keep ? Math.round((weighted / total) * 100) / 100 : 0,
    });
  };
  let cur: AttributedWord[] = [];
  for (const it of words) {
    cur.push(it);
    if (/[.!?]["')\]]*$/.test(it.w.text)) {
      close(cur);
      cur = [];
    }
  }
  close(cur);
  return out;
}

export function alignSegments(
  segments: TimedSegment[],
  turns: Turn[] | null,
  o = ALIGN,
): { lines: AlignedSegment[]; sentences: AlignedSegment[]; stats: AlignStats } {
  const stats: AlignStats = { speakers: 0, attributedMs: 0, unattributedMs: 0, overlapWords: 0, segmentTimingFallbacks: 0 };
  const kept = turns ? filterTurns(turns, o.minSpeakerMs) : [];
  stats.speakers = new Set(kept.map((t) => t.speaker)).size;
  const lines: AlignedSegment[] = [];
  const allWords: AttributedWord[] = [];
  for (const seg of segments) {
    if (seg.timing === 'segment') stats.segmentTimingFallbacks++;
    const attrs = seg.words.map((w) => (turns ? attributeWord(w, kept, o) : { speaker: null, share: 0, covered: false, conflict: false }));
    // Filling uncovered words may only use this segment's dominant speaker (most directly
    // overlapped time). Whisper places segment-final words late, often inside the next speaker's
    // turn, so a different speaker is never assigned by filling; that needs direct overlap.
    const direct = new Map<string, number>();
    attrs.forEach((at, i) => {
      if (at.speaker) direct.set(at.speaker, (direct.get(at.speaker) ?? 0) + Math.max(1, seg.words[i].endMs - seg.words[i].startMs));
    });
    const dominant = [...direct.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
    // Uncovered words (no turn at all) next to a single clearly nearest speaker join that speaker.
    // Conflicting (overlap) words are never filled.
    attrs.forEach((at, i) => {
      if (at.speaker || at.covered || !turns) return;
      const s = nearestSpeaker(seg.words[i], kept, o);
      if (s && s === dominant) {
        at.speaker = s;
        at.share = o.filledShare;
      }
    });
    // Fill remaining uncovered words when the nearest attributed words on both sides share one speaker.
    attrs.forEach((at, i) => {
      if (at.speaker || at.covered) return;
      let l = i - 1;
      while (l >= 0 && !attrs[l].speaker) l--;
      let r = i + 1;
      while (r < attrs.length && !attrs[r].speaker) r++;
      if (l >= 0 && r < attrs.length && attrs[l].speaker === attrs[r].speaker && attrs[l].speaker === dominant) {
        at.speaker = attrs[l].speaker;
        at.share = o.filledShare;
      }
    });
    // Runs: a line is split only where two different attributed speakers meet. Unattributed words
    // inside one speaker's run stay in it (lowering its heuristic attribution); unattributed words
    // between two different speakers become their own Unlabeled line.
    type Item = { w: Word; speaker: string | null; share: number };
    let run: { speaker: string | null; items: Item[] } = { speaker: null, items: [] };
    const emit = (speaker: string | null, items: Item[]) => {
      if (!items.length) return;
      const dur = (it: Item) => Math.max(1, it.w.endMs - it.w.startMs);
      const total = items.reduce((s, it) => s + dur(it), 0);
      const attributed = items.reduce((s, it) => s + (it.speaker ? dur(it) : 0), 0);
      const weighted = items.reduce((s, it) => s + dur(it) * (it.speaker ? it.share : 0), 0);
      const keep = !!speaker && attributed / total >= o.minLineShare;
      lines.push({
        startMs: items[0].w.startMs,
        endMs: items[items.length - 1].w.endMs,
        text: items.map((it) => it.w.text).join(' '),
        ...(keep && speaker ? { speaker } : {}),
        attribution: keep ? Math.round((weighted / total) * 100) / 100 : 0,
      });
    };
    seg.words.forEach((w, i) => {
      const at = attrs[i];
      const d = Math.max(0, w.endMs - w.startMs);
      if (at.speaker) stats.attributedMs += d;
      else {
        stats.unattributedMs += d;
        if (at.conflict) stats.overlapWords++;
      }
      const item: Item = { w, speaker: at.speaker, share: at.share };
      allWords.push(item);
      if (at.speaker && run.speaker && at.speaker !== run.speaker) {
        // speaker change: trailing unattributed words are ambiguous and get their own line
        let k = run.items.length;
        while (k > 0 && !run.items[k - 1].speaker) k--;
        emit(run.speaker, run.items.slice(0, k));
        emit(null, run.items.slice(k));
        run = { speaker: at.speaker, items: [item] };
        return;
      }
      if (at.speaker && !run.speaker) run.speaker = at.speaker;
      run.items.push(item);
    });
    emit(run.speaker, run.items);
  }
  return { lines, sentences: buildSentences(allWords, o), stats };
}

/** Parses sherpa-onnx diarization stdout lines such as "3.153 -- 4.418 speaker_01". */
export function parseTurns(stdout: string): Turn[] {
  const out: Turn[] = [];
  for (const m of stdout.matchAll(/^\s*(\d+(?:\.\d+)?)\s+--\s+(\d+(?:\.\d+)?)\s+(speaker_\d+)\s*$/gm)) {
    const s = Math.round(Number(m[1]) * 1000);
    const e = Math.round(Number(m[2]) * 1000);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) out.push({ startMs: s, endMs: e, speaker: m[3] });
  }
  return out;
}
