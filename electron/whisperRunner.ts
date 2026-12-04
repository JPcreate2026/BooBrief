import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, promises as fsp, readdirSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { alignSegments, parseTurns, wordsFromTokens, type AlignedSegment, type TimedSegment, type Turn } from './align';

/**
 * Local speech pipeline (Phases 3-4), main process only.
 * One 16 kHz mono WAV is written to a private temp folder, used by whisper.cpp (speech-to-text)
 * and then by sherpa-onnx (speaker diarization), and deleted afterwards on every path
 * (success, cancel, error, timeout), plus a sweep at startup and quit. No network access.
 * Speaker embeddings exist only inside the sherpa-onnx process and are never written or returned.
 * Provenance: docs/whisper-provenance.md, docs/diarization-provenance.md.
 */
export const ENGINE = 'whisper.cpp v1.9.5 (build b5454)';
export const MODEL = 'base.en';
export const DIARIZE_ENGINE = 'sherpa-onnx v2.0.3 (pyannote segmentation-3.0 + 3D-Speaker CAM++ en VoxCeleb)';

/** SHA-256 of every file whisper-cli loads. Mismatch or absence disables transcription. */
export const PINNED: Record<string, string> = {
  'whisper/whisper-cli.exe': '331dba46d6427105d2b802cdbc7eae916ea1c5abf9b0d3b5cfe460d8db8e4366',
  'whisper/whisper.dll': '034396d75bb5720c1851674ff64a96192b58f6927b68d334ebd254ce6cad9674',
  'whisper/ggml.dll': '31fe18616d872af9b6134b47a6dff8072ae4ecbe5df0273f4f8dc36766c9db8e',
  'whisper/ggml-base.dll': 'bede0d6b2d387236ecd2b5dd676d51c8984b5b6e0ae461a12174e9c01345c5f0',
  'whisper/ggml-cpu-x64.dll': '4b4b05caba40d4309b5d710ef74c59ba190516b8489f27bdb1ba11ae33c6e9d3',
  'whisper/ggml-cpu-sse42.dll': 'f060318772c4c2dbac312bbfff6ea700b85dbc502bb38585a7186d06d549301a',
  'whisper/ggml-cpu-sandybridge.dll': '04edbdebc01a1d421062a960881a4f34d520d99693999518243f332406444c6e',
  'whisper/ggml-cpu-haswell.dll': '1306b1014c8118d27234d8ddc0e66ced1f8c8476bf85071595fd182ea9b7263b',
  'whisper/ggml-cpu-skylakex.dll': '1774714cf93621406ff35344b54715619a83242ae3e331e44d98a3b35ce801be',
  'whisper/ggml-cpu-cannonlake.dll': '74127b40abd4f595d9db6af0fa313a02e18ff42fc228bfa05281e7c788dd4507',
  'whisper/ggml-cpu-cascadelake.dll': '4b11c427b844eeac87529af9a8d94b35aad2024666beb2a35e59fe3077e4b81e',
  'whisper/ggml-cpu-icelake.dll': '2b4dc4c66e7d8fe2807283816e9cf3b7f7d0556f59df34069871e37eab8aed40',
  'whisper/ggml-cpu-alderlake.dll': 'd8f5c56ea490394eeae8b271650f2647aecd039a542d6df9e0140726e62a4603',
  'models/ggml-base.en.bin': 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
};

/** SHA-256 of every file the diarization CLI loads. Mismatch or absence disables diarization only. */
export const PINNED_DIARIZE: Record<string, string> = {
  'diarize/sherpa-onnx-offline-speaker-diarization.exe': '7546a220118bc801dae9ade3c105919dc790e247725c3e02baf882a05b7cca4e',
  'diarize/onnxruntime.dll': '7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25',
  'diarize/onnxruntime_providers_shared.dll': '551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d',
  'models/diarization/pyannote-segmentation-3.0.onnx': '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  'models/diarization/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx': '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5',
};

export const MAX_WAV_BYTES = 44 + 16000 * 2 * 60 * 60; // 60 minutes of 16 kHz mono PCM16
export const MAX_SPEAKERS = 8;
/** Auto mode clustering distance threshold (sherpa default). Larger -> fewer speakers. */
export const AUTO_CLUSTER_THRESHOLD = 0.5;

export interface Segment {
  startMs: number;
  endMs: number;
  text: string;
}
export interface Availability {
  available: boolean;
  reason?: string;
}
export interface SttStatus extends Availability {
  engine: string;
  model: string;
  diarization: Availability & { engine: string };
}
export interface DiarizationInfo {
  status: 'ok' | 'off' | 'unavailable' | 'failed';
  speakers: number;
  /** Share of transcribed word time left unattributed, 0..1. */
  unattributedShare: number;
  overlapWords: number;
  elapsedMs: number;
  message?: string;
}
export interface TranscribeOptions {
  diarize?: boolean;
  /** 0 = Auto (threshold clustering), 1..MAX_SPEAKERS = expected speaker count. */
  speakers?: number;
}
export type ProgressFn = (pct: number, phase: 'transcribing' | 'diarizing') => void;
export type SttResult =
  | {
      ok: true;
      /** Display view: lines split where attributed speakers change. */
      segments: AlignedSegment[];
      /** Content view: complete chronological sentences, speaker attached afterwards (Phase 4.1). */
      sentences: AlignedSegment[];
      elapsedMs: number;
      whisperMs: number;
      diarization: DiarizationInfo;
    }
  | { ok: false; kind: 'cancelled' | 'busy' | 'invalid' | 'unavailable' | 'timeout' | 'failed'; message: string };

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
export const isWav = (b: Uint8Array) => b.length > 44 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE';

// Whisper marks non-speech as "[BLANK_AUDIO]", "(music)", "[ Silence ]" etc. Those are not words.
const NON_SPEECH = /^\s*[[(][^\])]*[\])]\s*$/;

type RawSeg = { offsets?: { from?: unknown; to?: unknown }; text?: unknown; tokens?: unknown };
const rawSegments = (json: string) => ((JSON.parse(json) as { transcription?: RawSeg[] }).transcription ?? []);

/** Parses whisper-cli JSON. Segments without numeric offsets are dropped, never guessed. */
export function parseWhisperJson(json: string): Segment[] {
  return parseWhisperFull(json).map(({ startMs, endMs, text }) => ({ startMs, endMs, text }));
}

/** Parses whisper-cli `-ojf` JSON into segments with validated word timings. */
export function parseWhisperFull(json: string): TimedSegment[] {
  const out: TimedSegment[] = [];
  for (const s of rawSegments(json)) {
    const text = String(s.text ?? '').trim();
    const from = s.offsets?.from;
    const to = s.offsets?.to;
    if (!text || NON_SPEECH.test(text) || typeof from !== 'number' || !Number.isFinite(from)) continue;
    const endMs = typeof to === 'number' && Number.isFinite(to) && to >= from ? to : from;
    out.push(wordsFromTokens({ startMs: from, endMs, text }, Array.isArray(s.tokens) ? s.tokens : undefined));
  }
  return out;
}

export const MIN_VOICED_MS = 300;

/**
 * Milliseconds above about -40 dBFS in 20 ms frames, for canonical PCM16 mono WAVs
 * (what the renderer sends). Returns null for other layouts, which are passed through.
 */
export function voicedMsPcm16(wav: Uint8Array): number | null {
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  if (ascii(wav, 12, 16) !== 'fmt ' || v.getUint16(20, true) !== 1 || v.getUint16(22, true) !== 1 || v.getUint16(34, true) !== 16) return null;
  if (ascii(wav, 36, 40) !== 'data') return null;
  const rate = v.getUint32(24, true);
  const n = Math.floor((wav.length - 44) / 2);
  const frame = Math.max(1, Math.round(rate / 50));
  let voiced = 0;
  for (let i = 0; i + frame <= n; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) {
      const s = v.getInt16(44 + j * 2, true) / 32768;
      sum += s * s;
    }
    if (Math.sqrt(sum / frame) > 0.01) voiced++;
  }
  return voiced * 20;
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

async function verify(vendorDir: string, pinned: Record<string, string>): Promise<Availability> {
  for (const [rel, want] of Object.entries(pinned)) {
    const file = path.join(vendorDir, ...rel.split('/'));
    if (!existsSync(file)) return { available: false, reason: `Missing ${rel}.` };
    if ((await sha256(file)) !== want) return { available: false, reason: `Integrity check failed for ${rel}.` };
  }
  return { available: true };
}

class StageError extends Error {
  constructor(
    readonly kind: 'cancelled' | 'timeout' | 'failed',
    message: string,
  ) {
    super(message);
  }
}

export class WhisperRunner {
  private job: { child: ChildProcess | null; cancelled: boolean } | null = null;
  private statusPromise: Promise<SttStatus> | null = null;
  readonly exe: string;
  readonly model: string;
  readonly diarizeExe: string;

  private readonly dv: string;

  constructor(private readonly opts: { vendorDir: string; tempDir: string; threads?: number; /** Defaults to vendorDir (tests point it elsewhere). */ diarizeVendorDir?: string }) {
    this.dv = opts.diarizeVendorDir ?? opts.vendorDir;
    this.exe = path.join(opts.vendorDir, 'whisper', 'whisper-cli.exe');
    this.model = path.join(opts.vendorDir, 'models', 'ggml-base.en.bin');
    this.diarizeExe = path.join(this.dv, 'diarize', 'sherpa-onnx-offline-speaker-diarization.exe');
  }

  /** Verifies presence and hashes of all pinned files once per run. */
  status(): Promise<SttStatus> {
    this.statusPromise ??= (async () => {
      const [w, d0] = await Promise.all([verify(this.opts.vendorDir, PINNED), verify(this.dv, PINNED_DIARIZE)]);
      // The portable ZIP leaves the whole speaker-separation runtime out; say so plainly instead of naming a file.
      const d = !d0.available && !existsSync(this.diarizeExe) ? { available: false, reason: 'Speaker separation is not included in this build.' } : d0;
      return { ...w, engine: ENGINE, model: MODEL, diarization: { ...d, engine: DIARIZE_ENGINE } };
    })().catch((e) => ({
      available: false,
      reason: String(e?.message ?? e),
      engine: ENGINE,
      model: MODEL,
      diarization: { available: false, reason: String(e?.message ?? e), engine: DIARIZE_ENGINE },
    }));
    return this.statusPromise;
  }

  get busy(): boolean {
    return !!this.job;
  }

  /** Deletes leftover files from BooBrief's private temp folder (only that folder). */
  sweep(): void {
    if (!existsSync(this.opts.tempDir)) return;
    for (const f of readdirSync(this.opts.tempDir)) {
      try {
        rmSync(path.join(this.opts.tempDir, f), { force: true });
      } catch {
        /* file may still be locked by a dying process; next sweep removes it */
      }
    }
  }

  /** Cancels the whole job, killing whichever subprocess is running. */
  cancel(): void {
    if (!this.job) return;
    this.job.cancelled = true;
    this.job.child?.kill();
  }

  private threads(): number {
    return this.opts.threads ?? Math.max(1, Math.min(8, os.availableParallelism() - 1));
  }

  /** Runs one subprocess with no shell, a timeout and cancellation. Resolves with its captured output. */
  private run(exe: string, args: string[], timeoutMs: number, onData: (s: string) => void): Promise<string> {
    const job = this.job!;
    if (job.cancelled) return Promise.reject(new StageError('cancelled', 'Cancelled'));
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let out = '';
      let timedOut = false;
      const data = (d: Buffer) => {
        const s = d.toString();
        out = (out + s).slice(-200_000);
        onData(s);
      };
      child.stdout?.on('data', data);
      child.stderr?.on('data', data);
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
      child.on('error', (e) => {
        clearTimeout(timer);
        job.child = null;
        reject(new StageError('failed', e.message));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        job.child = null;
        if (job.cancelled) reject(new StageError('cancelled', 'Cancelled'));
        else if (timedOut) reject(new StageError('timeout', `${path.basename(exe)} timed out`));
        else if (code !== 0) reject(new StageError('failed', `${path.basename(exe)} exited with code ${code}: ${out.trim().split('\n').pop() ?? ''}`));
        else resolve(out);
      });
    });
  }

  async transcribe(wav: Uint8Array, onProgress: ProgressFn = () => undefined, topts: TranscribeOptions = {}): Promise<SttResult> {
    if (this.job) return { ok: false, kind: 'busy', message: 'A transcription is already running.' };
    if (!isWav(wav) || wav.length > MAX_WAV_BYTES) return { ok: false, kind: 'invalid', message: 'Audio must be a WAV of at most 60 minutes.' };
    const speakers = topts.speakers ?? 0;
    if (!Number.isInteger(speakers) || speakers < 0 || speakers > MAX_SPEAKERS) return { ok: false, kind: 'invalid', message: 'Invalid speaker count.' };
    const st = await this.status();
    if (!st.available) return { ok: false, kind: 'unavailable', message: st.reason ?? 'Whisper unavailable.' };
    const off: DiarizationInfo = { status: 'off', speakers: 0, unattributedShare: 1, overlapWords: 0, elapsedMs: 0 };
    // Whisper invents words ("You", "Thank you.") on silence, so silent audio never reaches it.
    const voiced = voicedMsPcm16(wav);
    if (voiced !== null && voiced < MIN_VOICED_MS) return { ok: true, segments: [], sentences: [], elapsedMs: 0, whisperMs: 0, diarization: off };

    this.job = { child: null, cancelled: false };
    mkdirSync(this.opts.tempDir, { recursive: true });
    const base = path.join(this.opts.tempDir, randomUUID());
    const wavPath = `${base}.wav`;
    const jsonPath = `${base}.json`;
    const audioMs = ((wav.length - 44) / 32000) * 1000;
    const threads = String(this.threads());
    const t0 = Date.now();
    try {
      await fsp.writeFile(wavPath, wav, { mode: 0o600 });
      // Stage 1: speech-to-text with token timestamps (-ojf).
      await this.run(
        this.exe,
        ['-m', this.model, '-f', wavPath, '-l', 'en', '-t', threads, '-np', '-pp', '-sns', '-ojf', '-of', base],
        Math.max(60_000, audioMs * 2),
        (s) => {
          for (const m of s.matchAll(/progress =\s*(\d+)%/g)) onProgress(Math.min(100, Number(m[1])), 'transcribing');
        },
      );
      const timed = parseWhisperFull(await fsp.readFile(jsonPath, 'utf8'));
      const whisperMs = Date.now() - t0;

      // Stage 2: speaker diarization on the same WAV. Any failure falls back to unattributed lines.
      let turns: Turn[] | null = null;
      let diar: DiarizationInfo = off;
      if (topts.diarize && timed.length) {
        const t1 = Date.now();
        if (!st.diarization.available) diar = { ...off, status: 'unavailable', message: st.diarization.reason };
        else {
          try {
            onProgress(0, 'diarizing');
            const out = await this.run(
              this.diarizeExe,
              [
                '--print-args=false',
                `--segmentation.pyannote-model=${path.join(this.dv, 'models', 'diarization', 'pyannote-segmentation-3.0.onnx')}`,
                `--embedding.model=${path.join(this.dv, 'models', 'diarization', '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx')}`,
                `--segmentation.num-threads=${threads}`,
                `--embedding.num-threads=${threads}`,
                speakers > 0 ? `--clustering.num-clusters=${speakers}` : `--clustering.cluster-threshold=${AUTO_CLUSTER_THRESHOLD}`,
                '--min-duration-on=0.3',
                '--min-duration-off=0.5',
                wavPath,
              ],
              Math.max(60_000, audioMs * 2),
              (s) => {
                for (const m of s.matchAll(/progress\s+(\d+(?:\.\d+)?)%/g)) onProgress(Math.min(100, Math.round(Number(m[1]))), 'diarizing');
              },
            );
            turns = parseTurns(out);
            diar = { ...off, status: 'ok', elapsedMs: Date.now() - t1 };
          } catch (e) {
            if (e instanceof StageError && e.kind === 'cancelled') throw e;
            diar = { ...off, status: 'failed', elapsedMs: Date.now() - t1, message: (e as Error).message };
          }
        }
      }
      const { lines, sentences, stats } = alignSegments(timed, turns);
      if (diar.status === 'ok') {
        const total = stats.attributedMs + stats.unattributedMs;
        diar = { ...diar, speakers: stats.speakers, overlapWords: stats.overlapWords, unattributedShare: total ? Math.round((stats.unattributedMs / total) * 1000) / 1000 : 0 };
      }
      return { ok: true, segments: lines, sentences, elapsedMs: Date.now() - t0, whisperMs, diarization: diar };
    } catch (e) {
      const kind = e instanceof StageError ? e.kind : 'failed';
      return { ok: false, kind, message: (e as Error).message };
    } finally {
      this.job = null;
      await Promise.all([fsp.rm(wavPath, { force: true }), fsp.rm(jsonPath, { force: true })]).catch(() => this.sweep());
    }
  }
}

/** IPC wiring shared by main.ts and the smoke test, so tests exercise the real handlers. */
export function registerSttIpc(
  ipc: { handle(ch: string, fn: (e: any, ...a: any[]) => unknown): void; on(ch: string, fn: (e: any, ...a: any[]) => void): void },
  o: { runner: WhisperRunner; isTrusted: (e: any) => boolean; sendProgress: (pct: number, phase: string) => void },
): void {
  ipc.handle('boo:stt-status', async (e) =>
    o.isTrusted(e)
      ? o.runner.status()
      : { available: false, engine: ENGINE, model: MODEL, reason: 'untrusted', diarization: { available: false, engine: DIARIZE_ENGINE } },
  );
  ipc.handle('boo:transcribe', async (e, data: unknown, opts: unknown): Promise<SttResult> => {
    if (!o.isTrusted(e)) return { ok: false, kind: 'invalid', message: 'untrusted sender' };
    if (!(data instanceof Uint8Array)) return { ok: false, kind: 'invalid', message: 'Expected WAV bytes.' };
    const r = (opts ?? {}) as { diarize?: unknown; speakers?: unknown };
    if (typeof r.diarize !== 'boolean' && r.diarize !== undefined) return { ok: false, kind: 'invalid', message: 'Invalid options.' };
    if (r.speakers !== undefined && typeof r.speakers !== 'number') return { ok: false, kind: 'invalid', message: 'Invalid options.' };
    return o.runner.transcribe(data, o.sendProgress, { diarize: r.diarize as boolean | undefined, speakers: r.speakers as number | undefined });
  });
  ipc.on('boo:transcribe-cancel', (e) => {
    if (o.isTrusted(e)) o.runner.cancel();
  });
}
