import type { ActionItem, Echo, MeetingMinutes, RawSegment, TaskStatus, TranscriptLine } from '../types';
import type { Diarizer, Summarizer } from './interfaces';

/**
 * Temporary, keyword-based implementations of Diarizer and Summarizer (Phase 1.5).
 * They only report what the text explicitly says: no owner, deadline or decision is
 * ever guessed. A local model can later replace these behind the same interfaces.
 */

const PALETTE = ['#ff9bd2', '#7fe8ff', '#b9ff9b', '#ffd87a', '#c3a6ff', '#ffb38a', '#9bd0ff', '#f3a6ff'];
const UNLABELED: Echo = { id: 'e0', label: 'Unlabeled', color: '#c9c9d6' };

/** Maps each distinct source speaker tag to "Echo N" in order of first appearance. */
export function createRuleBasedDiarizer(): Diarizer {
  return {
    async assignEchoes(segments: RawSegment[]) {
      const byTag = new Map<string, Echo>();
      let needsUnlabeled = false;
      const lines: TranscriptLine[] = segments.map((s) => {
        const { speaker, ...rest } = s; // original tag is dropped here, only Echo ids survive
        if (!speaker) {
          needsUnlabeled = true;
          return { ...rest, echoId: UNLABELED.id };
        }
        const key = speaker.toLowerCase();
        let echo = byTag.get(key);
        if (!echo) {
          const n = byTag.size + 1;
          echo = { id: `e${n}`, label: `Echo ${n}`, color: PALETTE[(n - 1) % PALETTE.length] };
          byTag.set(key, echo);
        }
        return { ...rest, echoId: echo.id };
      });
      const echoes = [...byTag.values()];
      if (needsUnlabeled) echoes.push(UNLABELED);
      return { echoes, lines };
    },
  };
}

// ---- extraction helpers -------------------------------------------------------------

const DAY = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DUE = new RegExp(
  `\\b(?:by|before|until|no later than|due(?: on)?)\\s+(` +
    `end of (?:the )?(?:day|week|month|sprint)|(?:next |this )?${DAY}|tomorrow|today|(?:next|this) (?:week|month)|` +
    `(?:the )?\\d{1,2}(?:st|nd|rd|th)|\\d{1,2}/\\d{1,2}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?)`,
  'i',
);
const COMMIT = /\b(?:I will|I'll|I am going to|I'm going to|I plan to)\s+(.+)/i;
const UNASSIGNED =
  /\b(?:we (?:still )?need (?:someone|somebody|a volunteer|one of us) to|we (?:still )?(?:need|have) to|we should|(?:someone|somebody) (?:still )?(?:needs|has) to|(?:someone|somebody) should|action item:?)\s+(.+)/i;
const DECLINE = /^(?:no(?![ -](?:worries|problem))\b|sorry(?!,? (?:yes|sure))|i can't|i cannot|not (?:today|this week)|i'm busy)/i;
/** Conversational requests that are not tasks (\Can you hear me?\). */
const SMALL_TALK = /^(?:hear|see|repeat|say|explain|hold|wait|speak|mute|unmute|share your screen|go back)\b/i;
const HEDGE = /\b(?:if|unless|maybe|might|probably|perhaps)\b/i;
const DECISION = /(?:^you(?:'ve| have) (?:all )?(?:agreed|decided)\b)|\b(?:we(?:'ve| have)? (?:agreed|decided)|we(?:'ll| will) go with|let's go with|decision(?: is|:)|it's decided|(?:is|are|was|been) approved)\b/i;
const BARE_AGREE = /^(?:okay,? |ok,? )?(?:agreed|decided|approved)\W*$/i;
const REQUEST = /\b(?:can|could|would|will) you\s+(.+?)\?/i;
const ACCEPT = /^(?:sure|yes|yeah|okay|ok|will do|on it|happy to|no problem|no worries)\b/i;
const TOPIC = /\b(?:blocked|blocker|risk|concern|bug|bugs|issue|delay|delayed|deadline|budget|behind|late|cost)\b/i;

const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
const isQuestion = (s: string) => s.endsWith('?');
const trimEnd = (s: string) => s.replace(/[\s.,;:!]+$/, '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

function actionFrom(phrase: string, echoId: string | null, status: TaskStatus, fallbackDue?: string): ActionItem | null {
  const due = DUE.exec(phrase)?.[1] ?? fallbackDue ?? null;
  const text = cap(trimEnd(phrase.replace(DUE, '').replace(/\s{2,}/g, ' ')));
  return text.length >= 3 ? { text, echoId, due, status } : null;
}

export function extractDecisions(lines: TranscriptLine[]): string[] {
  const found: string[] = [];
  for (const l of lines) {
    const ss = sentences(l.text);
    ss.forEach((s, i) => {
      if (isQuestion(s) || HEDGE.test(s)) return;
      if (BARE_AGREE.test(s)) {
        const next = ss[i + 1];
        if (next && !isQuestion(next)) found.push(next);
      } else if (DECISION.test(s)) {
        found.push(s);
      }
    });
  }
  return [...new Set(found)];
}

/**
 * Minimum heuristic attribution share (see electron/align.ts) for a line's Echo to be used as an
 * action owner. Text input with explicit speaker tags has no attribution value and counts as reliable.
 */
export const OWNER_MIN_ATTRIBUTION = 0.8;
const reliableSpeaker = (l: TranscriptLine) => l.echoId !== 'e0' && (l.attribution ?? 1) >= OWNER_MIN_ATTRIBUTION;

export function extractActions(lines: TranscriptLine[]): ActionItem[] {
  const found: ActionItem[] = [];
  lines.forEach((l, idx) => {
    let committed = false;
    for (const s of sentences(l.text)) {
      if (isQuestion(s)) continue;
      const m = COMMIT.exec(s) ?? UNASSIGNED.exec(s);
      if (!m || HEDGE.test(s.slice(0, m.index))) continue;
      const committing = COMMIT.test(s);
      const owner = committing && reliableSpeaker(l) ? l.echoId : null;
      const a = actionFrom(m[1], owner, committing ? 'accepted' : 'open');
      if (a) {
        found.push(a);
        committed = true;
      }
    }
    // "Can you X by Friday?" answered by a different speaker with "Sure." => owner is the replier.
    const prev = lines[idx - 1];
    // The replier owns the request only when both lines are reliably attributed to different Echoes.
    // If attribution is uncertain the agreed action is kept without an owner. A reliable same-speaker
    // "request" and "reply" is not an agreement and is skipped.
    if (!committed && prev && ACCEPT.test(l.text)) {
      const r = REQUEST.exec(prev.text);
      const bothReliable = reliableSpeaker(l) && reliableSpeaker(prev);
      const sameSpeaker = prev.echoId === l.echoId && (bothReliable || prev.attribution === undefined);
      if (r && !sameSpeaker) {
        const a = actionFrom(r[1], bothReliable ? l.echoId : null, 'accepted', DUE.exec(l.text)?.[1]);
        if (a) found.push(a);
      }
    }
  });
  // Same task raised twice (e.g. open first, accepted later): keep one, preferring an owner, then acceptance.
  const rank = (a: ActionItem) => (a.echoId ? 2 : 0) + (a.status === 'accepted' ? 1 : 0);
  const byText = new Map<string, ActionItem>();
  for (const a of found) {
    const k = a.text.toLowerCase();
    const prev = byText.get(k);
    if (!prev) byText.set(k, a);
    else byText.set(k, { ...(rank(a) > rank(prev) ? a : prev), due: prev.due ?? a.due });
  }
  return [...byText.values()];
}

/**
 * "Can you X?" that the next turn neither accepts nor declines is only a proposal. It never becomes
 * an action item and never gets an owner.
 */
export function extractProposals(lines: TranscriptLine[], actions: ActionItem[]): ActionItem[] {
  const known = new Set(actions.map((a) => a.text.toLowerCase()));
  const out: ActionItem[] = [];
  lines.forEach((l, idx) => {
    const next = lines[idx + 1];
    // Only a reply from someone else settles a request; the asker continuing does not.
    if (next && next.echoId !== l.echoId && (ACCEPT.test(next.text) || DECLINE.test(next.text))) return;
    if (next && next.echoId === l.echoId && l.echoId !== 'e0' && ACCEPT.test(next.text)) return;
    for (const s of sentences(l.text)) {
      if (!isQuestion(s) || HEDGE.test(s)) continue;
      const r = REQUEST.exec(s);
      const a = r && !SMALL_TALK.test(r[1]) ? actionFrom(r[1], null, 'proposed') : null;
      if (a && !known.has(a.text.toLowerCase())) {
        known.add(a.text.toLowerCase());
        out.push(a);
      }
    }
  });
  return out;
}
export function createRuleBasedSummarizer(opts: { title: string }): Summarizer {
  return {
    async summarize(lines: TranscriptLine[], echoes: Echo[]): Promise<MeetingMinutes> {
      const decisions = extractDecisions(lines);
      const actions = extractActions(lines);
      const proposals = extractProposals(lines, actions);
      const summary: string[] = [];
      const named = echoes.filter((e) => e.id !== 'e0').length;
      const unlabeled = lines.filter((l) => l.echoId === 'e0').length;
      const turns = `${lines.length} turn${lines.length === 1 ? '' : 's'}`;
      if (named === 0) summary.push(`${turns}. Speakers were not separated, so no Echo labels or action owners are assigned.`);
      else
        summary.push(
          `${turns} from ${named} Echo${named === 1 ? '' : 'es'}` +
            (unlabeled ? `; ${unlabeled} turn${unlabeled === 1 ? '' : 's'} could not be attributed to a speaker and stay Unlabeled.` : '.'),
        );
      if (lines[0]) summary.push(`Opened with: "${clip(lines[0].text, 140)}"`);
      const topics = lines
        .flatMap((l) => sentences(l.text))
        .filter((s) => !isQuestion(s) && TOPIC.test(s) && !decisions.includes(s))
        .slice(0, 3);
      topics.forEach((t) => summary.push(`Mentioned: "${clip(t, 140)}"`));
      summary.push(
        decisions.length || actions.length
          ? `Keyword rules found ${decisions.length} decision${decisions.length === 1 ? '' : 's'} and ${actions.length} action item${actions.length === 1 ? '' : 's'}.`
          : 'Keyword rules found no explicit decisions or action items.',
      );
      return { title: opts.title, method: 'rule-based', summary, decisions, actions, proposals };
    },
  };
}
