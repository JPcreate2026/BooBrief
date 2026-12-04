import type { MeetingResult, AudioCapture } from '../types';
import type { MeetingServices } from './interfaces';

export async function processCapture(s: MeetingServices, capture: AudioCapture): Promise<MeetingResult> {
  const out = await s.transcriber.transcribe(capture);
  const views = Array.isArray(out) ? { lines: out, content: out } : out;
  // Map both views in one call so Echo numbering is identical for display and content.
  const n = views.lines.length;
  const { echoes, lines: all } = await s.diarizer.assignEchoes(views.content === views.lines ? views.lines : [...views.lines, ...views.content]);
  const lines = all.slice(0, n);
  const content = views.content === views.lines ? lines : all.slice(n);
  // Extraction runs on the content view (complete sentences); owners come from its attribution.
  const minutes = await s.summarizer.summarize(content, echoes);
  return { echoes, lines, content, minutes };
}
