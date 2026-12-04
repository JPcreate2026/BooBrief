interface SttDiarizationInfo {
  status: 'ok' | 'off' | 'unavailable' | 'failed';
  speakers: number;
  unattributedShare: number;
  overlapWords: number;
  elapsedMs: number;
  message?: string;
}
interface BooApi {
  setExpanded(expanded: boolean): void;
  /** `ghost` = the ghost's centre in window CSS px, so pinning keeps Wisp exactly where the ghost was. */
  setAlwaysOnTop(on: boolean, ghost?: { x: number; y: number } | null): Promise<boolean>;
  dragStart(): void;
  dragMove(dx: number, dy: number): void;
  dragEnd(): void;
  setPanelRect(r: { x: number; y: number; width: number; height: number } | null): void;
  setEngaged(on: boolean): void;
  onPinLayout(cb: (l: unknown) => void): () => void;
  onPointerZone(cb: (z: 'wisp' | 'panel' | 'none') => void): () => void;
  onPinEngage(cb: (on: boolean) => void): () => void;
  onPinShortcut(cb: (ok: boolean) => void): () => void;
  copyText(text: string): Promise<boolean>;
  setMicConsent(on: boolean): Promise<boolean>;
  sttStatus(): Promise<{
    available: boolean;
    reason?: string;
    engine: string;
    model: string;
    diarization: { available: boolean; reason?: string; engine: string };
  }>;
  transcribe(
    wav: Uint8Array,
    opts?: { diarize?: boolean; speakers?: number },
  ): Promise<
    | {
        ok: true;
        segments: { startMs: number; endMs: number; text: string; speaker?: string; attribution: number }[];
        sentences: { startMs: number; endMs: number; text: string; speaker?: string; attribution: number }[];
        elapsedMs: number;
        whisperMs: number;
        diarization: SttDiarizationInfo;
      }
    | { ok: false; kind: 'cancelled' | 'busy' | 'invalid' | 'unavailable' | 'timeout' | 'failed'; message: string }
  >;
  cancelTranscribe(): void;
  onTranscribeProgress(cb: (pct: number, phase: 'transcribing' | 'diarizing') => void): () => void;
  quit(): void;
}
interface Window {
  boo?: BooApi;
}