import type { AudioCapture } from '../types';
import type { AudioRecorder, MeetingServices } from './interfaces';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from './ruleBased';
import { parseTranscript } from './transcriptParser';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** No microphone and no audio: only measures elapsed time while the "recording" runs. */
export function createSimulatedRecorder(): AudioRecorder {
  let startedAt = 0;
  return {
    kind: 'simulated',
    async start() {
      startedAt = Date.now();
    },
    async stop(): Promise<AudioCapture> {
      return { source: 'simulated', durationMs: Date.now() - startedAt };
    },
  };
}

/**
 * Phase 1.5 services: synthetic transcript text in, rule-based minutes out.
 * To go real later, replace `recorder` (microphone), `transcriber` (speech-to-text),
 * `diarizer` and `summarizer` one at a time. The UI and pipeline do not change.
 */
export function createTextServices(text: string, title: string, recorder: AudioRecorder = createSimulatedRecorder()): MeetingServices {
  return {
    recorder,
    transcriber: {
      async transcribe() {
        await sleep(600); // short pause so the ghost's "processing" state is visible
        return parseTranscript(text);
      },
    },
    diarizer: createRuleBasedDiarizer(),
    summarizer: createRuleBasedSummarizer({ title }),
  };
}
