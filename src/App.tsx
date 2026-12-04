import { useCallback, useEffect, useRef, useState } from 'react';
import { Ghost } from './components/Ghost';
import { createTextServices } from './services/simulated';
import { createMicrophoneRecorder, micErrorText, type MicStatus } from './services/microphone';
import { SttError, createWhisperTranscriber, type DiarizationInfo, type SttPhase, type WhisperTranscriber } from './services/whisper';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from './services/ruleBased';
import { processCapture } from './services/pipeline';
import { speakerNote, toMarkdown } from './services/markdown';

/** Test-only controls (e.g. "Test error state") appear only when the page is loaded with ?test, as the smoke test does. The packaged app never adds it. */
const TEST_HOOKS = new URLSearchParams(window.location.search).has('test');
import { MAX_TRANSCRIPT_CHARS, parseTranscript } from './services/transcriptParser';
import { DEFAULT_SAMPLE_ID, SAMPLES } from './data/samples';
import type { MeetingServices } from './services/interfaces';
import type { AudioCapture, Echo, GhostState, MeetingResult, TranscriptLine } from './types';

type Tab = 'summary' | 'decisions' | 'actions' | 'transcript' | 'source';
type Input = 'simulated' | 'mic';
const TABS: { id: Tab; label: string }[] = [
  { id: 'summary', label: 'Minutes' },
  { id: 'decisions', label: 'Decisions' },
  { id: 'actions', label: 'Actions' },
  { id: 'transcript', label: 'Echoes' },
  { id: 'source', label: 'Source' },
];

const MESSAGES: Record<GhostState, string> = {
  idle: 'Boo! Ready when you are.',
  listening: 'Listening with both ears... (pretend ones)',
  processing: 'Conjuring your minutes...',
  completed: 'All done! Minutes summoned.',
  error: 'Eek! Something went bump.',
};
const MIC_MESSAGE = 'I can hear you! Recording only, no transcribing yet.';

const MIC_LABEL: Record<MicStatus, string> = {
  off: 'Mic off',
  requesting: 'Asking for mic...',
  live: '● Mic live',
  released: 'Mic released',
  blocked: 'Mic blocked',
  error: 'Mic error',
};

/** Plain-language summary of the speaker-separation outcome. Attribution figures are heuristics. */
function diarText(d: DiarizationInfo | null): string {
  if (!d || d.status === 'off') return 'Speakers were not separated, so all lines are Unlabeled and no action owners are assigned.';
  if (d.status === 'unavailable')
    return d.message?.startsWith('Speaker separation') ? `${d.message} All lines are Unlabeled.` : `Speaker separation is unavailable (${d.message ?? 'files missing'}), so all lines are Unlabeled.`;
  if (d.status === 'failed') return 'Speaker separation failed, so all lines are Unlabeled and no action owners are assigned.';
  if (d.speakers === 0) return 'No speaker could be told apart reliably, so all lines are Unlabeled.';
  const pct = Math.round(d.unattributedShare * 100);
  return (
    `Speakers separated on this device: ${d.speakers} Echo${d.speakers === 1 ? '' : 'es'} (labels are for this session only). ` +
    (pct ? `About ${pct}% of the speech could not be attributed reliably and stays Unlabeled.` : 'All speech was attributed.') +
    ' Attribution is a heuristic, not a confidence score.'
  );
}

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const size = (b = 0) => (b >= 1024 * 1024 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function EchoTag({ echo }: { echo?: Echo }) {
  if (!echo) return null;
  return (
    <span className="echo-tag" style={{ background: echo.color }}>
      {echo.label}
    </span>
  );
}

type SttStatus = Awaited<ReturnType<BooApi['sttStatus']>>;
const sttUnavailable = (reason: string): SttStatus => ({
  available: false,
  reason,
  engine: 'whisper.cpp',
  model: 'base.en',
  diarization: { available: false, reason, engine: 'sherpa-onnx' },
});

const COLLAPSE_DELAY_MS = 600;
interface PinLayoutMsg {
  placement: 'above' | 'below';
  wispLeft: number;
  wispTop: number;
  wispWidth: number;
  wispHeight: number;
  panelLeft: number;
  panelWidth: number;
  panelMaxHeight: number;
  gap: number;
}
function parsePinLayout(v: unknown): PinLayoutMsg | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const keys = ['wispLeft', 'wispTop', 'wispWidth', 'wispHeight', 'panelLeft', 'panelWidth', 'panelMaxHeight', 'gap'] as const;
  if ((o.placement !== 'above' && o.placement !== 'below') || keys.some((k) => typeof o[k] !== 'number' || !Number.isFinite(o[k]))) return null;
  return o as unknown as PinLayoutMsg;
}

export function App() {
  const [sampleId, setSampleId] = useState(DEFAULT_SAMPLE_ID);
  const [mode, setMode] = useState<'sample' | 'paste'>('sample');
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const [liveEchoes, setLiveEchoes] = useState<Echo[]>([]);
  const servicesRef = useRef<MeetingServices | null>(null);
  const sample = SAMPLES.find((x) => x.id === sampleId) ?? SAMPLES[0];
  const sourceText = mode === 'paste' ? pasted : sample.text;
  const sourceTitle = mode === 'paste' ? 'Pasted transcript (synthetic)' : sample.title;
  const canStart = sourceText.trim().length > 0;
  const [state, setState] = useState<GhostState>('idle');
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [tab, setTab] = useState<Tab>('summary');
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState<TranscriptLine[]>([]);
  const [result, setResult] = useState<MeetingResult | null>(null);
  const [boo, setBoo] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  // Phase 2: microphone input
  const [input, setInput] = useState<Input>('simulated');
  const [consentOpen, setConsentOpen] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatus>('off');
  const [micDetail, setMicDetail] = useState('');
  const [level, setLevel] = useState(0);
  const [capture, setCapture] = useState<AudioCapture | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  // Phase 3: local transcription
  const [stt, setStt] = useState<SttStatus | null>(null);
  const [checkingStt, setCheckingStt] = useState(false);
  const [transcript, setTranscript] = useState<'whisper' | 'text'>('text');
  const [phase, setPhase] = useState<{ p: SttPhase; pct: number } | null>(null);
  const [sttMs, setSttMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Phase 4: speaker separation ('off' | 'auto' | expected count)
  const [speakerSetting, setSpeakerSetting] = useState<string>('auto');
  const [diar, setDiar] = useState<DiarizationInfo | null>(null);
  // Pinned (Wisp) mode: layout comes from the main process; the panel is revealed by hover or click.
  const [pinLayout, setPinLayout] = useState<PinLayoutMsg | null>(null);
  const [reveal, setReveal] = useState(false);
  const [hint, setHint] = useState(false);
  const [shortcutOk, setShortcutOk] = useState(true);
  const wispRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const collapseTimer = useRef<number | null>(null);
  const engagedRef = useRef(false);
  const lastRect = useRef('null');
  const zoneRef = useRef<'wisp' | 'panel' | 'none'>('none');
  const transcriberRef = useRef<WhisperTranscriber | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  const useWhisper = input === 'mic' && transcript === 'whisper';

  const clearTimers = () => {
    timers.current.forEach((t) => clearInterval(t));
    timers.current = [];
  };
  /** Stops any microphone capture and releases the device. Safe to call any time. */
  const releaseMic = () => servicesRef.current?.recorder.dispose?.();
  const discardAudio = () => {
    setClipUrl((u) => {
      if (u) URL.revokeObjectURL(u);
      return null;
    });
    setCapture((c) => (c ? { ...c, audio: undefined } : c));
  };

  useEffect(() => {
    window.boo
      ?.sttStatus()
      .then(setStt)
      .catch(() => setStt(sttUnavailable('Status unavailable')));
  }, []);

  useEffect(() => {
    const onExit = () => {
      transcriberRef.current?.cancel();
      releaseMic();
    };
    window.addEventListener('pagehide', onExit);
    window.addEventListener('beforeunload', onExit);
    return () => {
      window.removeEventListener('pagehide', onExit);
      window.removeEventListener('beforeunload', onExit);
      clearTimers();
      releaseMic();
    };
  }, []);

  const toggleExpanded = useCallback((v: boolean) => {
    setExpanded(v);
    window.boo?.setExpanded(v);
  }, []);

  const cancelCollapse = () => {
    if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current);
    collapseTimer.current = null;
  };
  /** Hide the panel shortly after the pointer leaves, unless the user is working in it. */
  const scheduleCollapse = () => {
    cancelCollapse();
    if (engagedRef.current) return;
    collapseTimer.current = window.setTimeout(() => {
      if (!engagedRef.current) setReveal(false);
    }, COLLAPSE_DELAY_MS);
  };
  /** Engaged = click or keyboard: the window takes focus and the panel stays until Esc or the user clicks away. */
  const engage = (on: boolean) => {
    engagedRef.current = on;
    window.boo?.setEngaged(on);
    cancelCollapse();
    if (on || zoneRef.current === 'none') setReveal(on);
  };
  const onPanelFocus = (e: React.FocusEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (!engagedRef.current && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) engage(true);
  };
  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') engage(false);
  };

  useEffect(() => {
    const api = window.boo;
    if (!api) return;
    const offs = [
      api.onPinLayout((l) => {
        const p = parsePinLayout(l);
        if (p) setPinLayout(p);
      }),
      api.onPointerZone((z) => {
        zoneRef.current = z;
        if (z === 'none') scheduleCollapse();
        else {
          cancelCollapse();
          setReveal(true);
        }
      }),
      api.onPinEngage((on) => {
        engagedRef.current = on;
        if (on) {
          cancelCollapse();
          setReveal(true);
          // Ctrl+Alt+B: give keyboard users a focused starting point.
          window.setTimeout(() => {
            if (!panelRef.current?.contains(document.activeElement)) wispRef.current?.querySelector<HTMLElement>('.stage')?.focus();
          }, 0);
        } else if (zoneRef.current === 'none') scheduleCollapse(); // still hovering: keep it open
      }),
      api.onPinShortcut(setShortcutOk),
    ];
    return () => {
      offs.forEach((off) => off());
      cancelCollapse();
    };
  }, []);

  // Tell main where the panel is so it can let clicks through everywhere else.
  useEffect(() => {
    if (!pinned) return;
    const r = reveal ? panelRef.current?.getBoundingClientRect() : undefined;
    const rect = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
    const key = JSON.stringify(rect);
    if (key !== lastRect.current) {
      lastRect.current = key;
      window.boo?.setPanelRect(rect);
    }
  });

  const togglePin = async () => {
    const next = !pinned;
    // Measure where the ghost really is (the card layout moves it, e.g. with the summary open) so Wisp appears on the same spot.
    const g = next ? document.querySelector('svg.ghost')?.getBoundingClientRect() : undefined;
    const ghost = g ? { x: g.left + g.width / 2, y: g.top + g.height / 2 } : null;
    const actual = (await window.boo?.setAlwaysOnTop(next, ghost)) ?? next;
    setPinned(actual);
    engagedRef.current = false;
    cancelCollapse();
    setReveal(false);
    lastRect.current = 'null';
    if (!actual) {
      setPinLayout(null);
      setHint(false);
      return;
    }
    let seen = false;
    try {
      seen = localStorage.getItem('boobrief.wispHint') === '1';
      localStorage.setItem('boobrief.wispHint', '1');
    } catch {
      /* storage unavailable: show the hint each time */
    }
    if (!seen) {
      setHint(true);
      window.setTimeout(() => setHint(false), 7000);
    }
  };

  const chooseInput = async (next: Input) => {
    if (next === input) return;
    if (next === 'mic') {
      setConsentOpen(true);
      return;
    }
    await window.boo?.setMicConsent(false); // main process denies the mic again
    setInput('simulated');
    setMicStatus('off');
    setMicDetail('');
  };
  const allowMic = async () => {
    if (checkingStt) return;
    const ok = (await window.boo?.setMicConsent(true)) ?? false;
    if (ok) {
      // The speech-engine check hashes the model once after launch. If it has not finished, wait for it
      // instead of silently falling back to simulated text.
      let status = stt;
      if (!status) {
        setCheckingStt(true);
        status = (await window.boo?.sttStatus().catch(() => null)) ?? sttUnavailable('Status unavailable');
        setCheckingStt(false);
        setStt(status);
      }
      setConsentOpen(false);
      setInput('mic');
      setTranscript(status.available ? 'whisper' : 'text');
      setMicStatus('off');
    } else {
      setConsentOpen(false);
      setMicStatus('error');
      setMicDetail('Consent could not be registered.');
    }
  };

  const onMicStatus = (s: MicStatus, detail?: string) => {
    setMicStatus(s);
    setMicDetail(detail ?? '');
    if (s === 'error') {
      clearTimers();
      setState((cur) => (cur === 'listening' ? 'error' : cur));
    }
  };

  const start = async () => {
    if (busy.current || !(canStart || useWhisper)) return;
    busy.current = true;
    try {
      setErrorMsg(null);
      setSttMs(0);
      setDiar(null);
      releaseMic();
      discardAudio();
      setCapture(null);
      setResult(null);
      setCopied('');
      setLive([]);
      setElapsed(0);
      setLevel(0);
      const recorder = input === 'mic' ? createMicrophoneRecorder({ onLevel: setLevel, onStatus: onMicStatus }) : undefined;
      let services: MeetingServices;
      if (useWhisper && recorder) {
        const speakers = speakerSetting === 'off' || !stt?.diarization.available ? null : speakerSetting === 'auto' ? 0 : Number(speakerSetting);
        const transcriber = createWhisperTranscriber({ onPhase: (p, pct) => setPhase({ p, pct }), speakers });
        transcriberRef.current = transcriber;
        const title = `Microphone recording, ${new Date().toLocaleString()}`;
        services = { recorder, transcriber, diarizer: createRuleBasedDiarizer(), summarizer: createRuleBasedSummarizer({ title }) };
      } else {
        transcriberRef.current = null;
        services = createTextServices(sourceText, sourceTitle, recorder);
      }
      servicesRef.current = services;
      // Simulated input previews the synthetic turns. Mic input shows no live text (no speech-to-text yet).
      const preview = input === 'simulated' ? await services.diarizer.assignEchoes(parseTranscript(sourceText)) : null;
      setLiveEchoes(preview?.echoes ?? []);
      await services.recorder.start();
      setState('listening');
      const t0 = Date.now();
      let shown = 0;
      timers.current.push(
        window.setInterval(() => {
          const ms = Date.now() - t0;
          setElapsed(ms);
          if (!preview) return;
          const due = Math.min(preview.lines.length, Math.floor(ms / 700) + 1);
          while (shown < due) {
            const line = preview.lines[shown++];
            setLive((l) => [...l, line]);
          }
        }, 250),
      );
    } catch (e) {
      clearTimers();
      releaseMic();
      // Say why (for example no microphone connected) instead of only the generic error bubble.
      setErrorMsg(input === 'mic' ? `Eek! ${micErrorText(e)}` : null);
      setState('error');
    } finally {
      busy.current = false;
    }
  };

  const stop = async () => {
    if (state !== 'listening' || busy.current) return;
    busy.current = true;
    clearTimers();
    setState('processing');
    try {
      const services = servicesRef.current;
      if (!services) throw new Error('no session');
      const cap = await services.recorder.stop(); // microphone is released here
      setCapture(cap);
      if (cap.audio && cap.audio.size > 0) setClipUrl(URL.createObjectURL(cap.audio));
      const r = await processCapture(services, cap);
      setSttMs(transcriberRef.current?.elapsedMs ?? 0);
      setDiar(transcriberRef.current?.diarization ?? null);
      setResult(r);
      setState('completed');
      setTab('summary');
      toggleExpanded(true);
    } catch (e) {
      releaseMic();
      if (e instanceof SttError && e.kind === 'cancelled') {
        // Cancel discards the session entirely and returns to idle.
        discardAudio();
        setCapture(null);
        setState('idle');
        setBubble('Cancelled. Audio discarded.');
        window.setTimeout(() => setBubble(null), 2500);
      } else {
        setErrorMsg(e instanceof SttError ? `Eek! ${e.message}` : null);
        setState('error');
      }
    } finally {
      setPhase(null);
      busy.current = false;
    }
  };

  const cancelTranscription = () => transcriberRef.current?.cancel();

  const reset = () => {
    clearTimers();
    releaseMic();
    discardAudio();
    setCapture(null);
    setErrorMsg(null);
    setState('idle');
    setLive([]);
    setElapsed(0);
  };

  const transcribed = capture?.source === 'microphone' && transcriberRef.current !== null && !!result;
  const noSpeech = transcribed && result!.lines.length === 0;
  const audioNote =
    capture?.source === 'microphone' && result
      ? transcribed
        ? `Real microphone audio (${fmt(capture.durationMs)}) was transcribed locally with whisper.cpp ${stt?.model ?? 'base.en'}. ${diarText(diar)}`
        : `Real microphone audio was captured (${fmt(capture.durationMs)}, kept in memory only) but NOT transcribed. The transcript and minutes are simulated from: ${result.minutes.title}.`
      : undefined;

  const copyMarkdown = async () => {
    if (!result) return;
    const ok = (await window.boo?.copyText(toMarkdown(result, { audioNote, inputLabel: transcribed ? 'local Whisper transcript' : undefined }))) ?? false;
    setCopied(ok ? 'ok' : 'fail');
    window.setTimeout(() => setCopied(''), 1800);
  };
  const simulateError = () => {
    clearTimers();
    releaseMic();
    setErrorMsg(null);
    setState('error');
  };
  const quit = () => {
    transcriberRef.current?.cancel();
    releaseMic();
    window.boo?.quit();
  };

  // Click-vs-drag on the ghost. Dragging moves the window; a click triggers a reaction.
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.screenX, y: e.screenY, moved: false };
    window.boo?.dragStart();
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.screenX - d.x;
    const dy = e.screenY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) window.boo?.dragMove(dx, dy);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d) window.boo?.dragEnd();
    if (d && !d.moved) {
      if (pinned) engage(true); // clicking Wisp opens the controls with focus; Esc or clicking away closes them
      setBoo(true);
      setBubble('BOO!');
      window.setTimeout(() => setBoo(false), 700);
      window.setTimeout(() => setBubble(null), 1200);
    }
  };

  const echoes = result?.echoes ?? liveEchoes;
  const echoOf = (id: string) => echoes.find((e) => e.id === id);
  const lines = result ? result.lines : live;
  const minutes = result?.minutes;
  const listening = state === 'listening';
  const locked = listening || state === 'processing';
  const micListening = listening && input === 'mic';

  const headerEl = (
      <header className="topbar">
        {useWhisper ? (
          <span className="demo-badge mic" title="Real microphone audio, transcribed on this device with whisper.cpp base.en. Minutes come from keyword rules, not AI.">
            MIC INPUT · local Whisper · rule-based
          </span>
        ) : input === 'mic' ? (
          <span className="demo-badge mic" title="Real microphone audio is recorded in memory. The transcript is still simulated from the Source tab. Minutes come from keyword rules, not AI.">
            MIC INPUT · simulated transcript · rule-based
          </span>
        ) : (
          <span className="demo-badge" title="Synthetic text only. No audio is captured. Minutes come from simple keyword rules, not AI.">
            DEMO MODE · synthetic text · rule-based
          </span>
        )}
        <div className="top-actions">
          <button
            className={`icon-btn${pinned ? ' on' : ''}`}
            onClick={togglePin}
            aria-pressed={pinned}
            title={pinned ? 'Always on top: on' : 'Always on top: off'}
          >
            📌
          </button>
          <button className="icon-btn exit" onClick={quit} title="Exit BooBrief">
            ✕
          </button>
        </div>
      </header>
  );

  const defaultBubble =
            (micListening
              ? useWhisper
                ? 'I can hear you! I will transcribe after you stop.'
                : MIC_MESSAGE
              : phase
                ? phase.p === 'converting'
                  ? 'Tuning my spectral ears...'
                  : phase.p === 'diarizing'
                    ? `Telling the Echoes apart... ${phase.pct}%`
                    : `Hearing the whispers... ${phase.pct}%`
                : state === 'error' && errorMsg
                  ? errorMsg
                  : state === 'completed' && noSpeech
                    ? 'Only silence... no whispers heard.'
                    : MESSAGES[state]);
  const pinMode = pinned && !!pinLayout;
  /** Count shown on a tab once there are results. */
  const badgeFor = (id: Tab): number | null => {
    if (!result) return null;
    if (id === 'decisions') return result.minutes.decisions.length;
    if (id === 'actions') return result.minutes.actions.length;
    if (id === 'transcript') return result.echoes.filter((e) => e.id !== 'e0').length;
    return null;
  };
  const speechMissing = input === 'mic' && !!stt && !stt.available;
  const sttMissingEl = speechMissing ? (
    <div className="stt-missing" role="alert">
      <strong>Speech engine missing.</strong> BooBrief can record, but cannot turn speech into text on this device
      {stt?.reason ? ` (${stt.reason})` : ''}. Minutes will use the Source text instead. See the README for how to add the speech files.
    </div>
  ) : null;
  const stageEl = (
      <div
        className={`stage${pinMode ? ' wisp' : ''}${listening ? ' is-recording' : ''}${expanded && !pinMode ? ' compact' : ''}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        title={pinMode ? 'Wisp: hover for meeting controls, click to open, drag to move' : 'Drag me! Click me!'}
        {...(pinMode
          ? {
              role: 'button',
              tabIndex: 0,
              'aria-label': `Wisp. ${listening ? 'Recording in progress. ' : ''}Press Enter to open meeting controls.`,
              'aria-expanded': reveal,
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  engage(true);
                } else if (e.key === 'Escape') engage(false);
              },
            }
          : {})}
      >
        {!pinMode && <div className={`bubble${bubble ? ' bubble-boo' : ''}`}>{bubble ?? defaultBubble}</div>}
        <Ghost state={state} boo={boo} />
        {phase && (
          <div className="stt-progress" role="progressbar" aria-valuenow={phase.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Transcription progress">
            <span style={{ width: `${phase.p === 'converting' ? 3 : Math.max(3, phase.pct)}%` }} />
          </div>
        )}
        {listening &&
          (input === 'mic' ? (
            <div className="rec mic" role="status">
              <span className="rec-dot" /> 🎙 MIC LIVE {fmt(elapsed)}
              <span className="level" aria-label={`Audio level ${Math.round(level * 100)}%`}>
                <span className="level-fill" data-level={level.toFixed(3)} style={{ width: `${Math.round(level * 100)}%` }} />
              </span>
            </div>
          ) : (
            <div className="rec" role="status">
              <span className="rec-dot" /> REC (simulated) {fmt(elapsed)}
            </div>
          ))}
      </div>
  );
  const inputEl = (
      <div className="input-toggle" role="group" aria-label="Audio input">
        <span>Input:</span>
        <button className={input === 'simulated' ? 'on' : ''} aria-pressed={input === 'simulated'} disabled={locked} onClick={() => chooseInput('simulated')}>
          Simulated
        </button>
        <button className={input === 'mic' ? 'on' : ''} aria-pressed={input === 'mic'} disabled={locked} onClick={() => chooseInput('mic')}>
          🎙 Microphone
        </button>
        <span className={`mic-status ${input === 'mic' ? micStatus : 'none'}`} title={micDetail || undefined}>
          {input === 'mic' ? MIC_LABEL[micStatus] : 'No audio'}
        </span>
      </div>
  );
  const controlsEl = (
      <div className="controls">
        {state === 'listening' ? (
          <button className="btn stop" onClick={stop}>
            ■ Stop recording
          </button>
        ) : state === 'processing' ? (
          <>
            <button className="btn" disabled>
              {phase
                ? phase.p === 'converting'
                  ? 'Converting audio...'
                  : phase.p === 'diarizing'
                    ? `Separating speakers ${phase.pct}%`
                    : `Transcribing ${phase.pct}%`
                : 'Working...'}
            </button>
            {transcriberRef.current && (
              <button className="btn ghosty" onClick={cancelTranscription}>
                Cancel
              </button>
            )}
          </>
        ) : state === 'completed' || state === 'error' ? (
          <>
            {result && state === 'completed' && (
              <button className="btn export" onClick={copyMarkdown}>
                {copied === 'ok' ? 'Copied!' : copied === 'fail' ? 'Copy failed' : 'Copy as Markdown'}
              </button>
            )}
            <button className="btn start" onClick={start}>
              ● New session
            </button>
            <button className="btn ghosty" onClick={reset}>
              Reset
            </button>
          </>
        ) : (
          <button className="btn start" onClick={start} disabled={!(canStart || useWhisper)} title={canStart || useWhisper ? undefined : 'Add a transcript in the Source tab'}>
            ● Start recording
          </button>
        )}
        <button className="btn ghosty" onClick={() => toggleExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? '▾ Hide' : '▸ Summary'}
        </button>
      </div>
  );
  const panelEl = (
        <section className="panel">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                {t.label}
                {badgeFor(t.id) !== null && (
                  <span className="count-badge" aria-label={`${badgeFor(t.id)} ${t.label.toLowerCase()}`}>
                    {badgeFor(t.id)}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div className="panel-body">
            {tab === 'transcript' ? (
              lines.length ? (
                <ul className="transcript">
                  {lines.map((l, i) => (
                    <li key={i}>
                      <EchoTag echo={echoOf(l.echoId)} /> {l.startMs !== undefined && <span className="ts">{fmt(l.startMs)}</span>}
                      <p>{l.text}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty
                  text={
                    micListening
                      ? useWhisper
                        ? 'Audio is being captured. Whisper transcribes it on this device after you stop (no live text yet).'
                        : 'Audio is being captured but not transcribed. A simulated transcript appears after Stop.'
                      : noSpeech
                        ? 'No speech was detected.'
                        : 'No whispers yet. Start a recording to hear the Echoes.'
                  }
                />
              )
            ) : tab === 'source' ? (
              <div className="source">
                {input === 'mic' && (
                  <fieldset className="stt-choice" disabled={locked}>
                    <legend>Microphone transcript</legend>
                    <label title={stt?.available ? undefined : stt?.reason}>
                      <input type="radio" name="stt" checked={transcript === 'whisper'} disabled={!stt?.available} onChange={() => setTranscript('whisper')} /> Local
                      Whisper ({stt?.model ?? 'base.en'}, on this device)
                    </label>
                    {!stt?.available && <p className="warn">Unavailable: {stt?.reason ?? 'checking...'}</p>}
                    <label>
                      <input type="radio" name="stt" checked={transcript === 'text'} onChange={() => setTranscript('text')} /> Source text below (simulated)
                    </label>
                    {transcript === 'whisper' && (
                      <label className="speakers" title={stt?.diarization.available ? 'Knowing the number of speakers improves separation.' : stt?.diarization.reason}>
                        Speakers:
                        <select value={speakerSetting} disabled={!stt?.diarization.available} onChange={(e) => setSpeakerSetting(e.target.value)} aria-label="Expected speakers">
                          <option value="auto">Auto</option>
                          {[1, 2, 3, 4, 5, 6].map((n) => (
                            <option key={n} value={String(n)}>
                              {n}
                            </option>
                          ))}
                          <option value="off">Do not separate</option>
                        </select>
                      </label>
                    )}
                    {transcript === 'whisper' && !stt?.diarization.available && (
                <p className="warn">
                  {stt?.diarization.reason?.startsWith('Speaker separation')
                    ? `${stt.diarization.reason} Every line is Unlabeled.`
                    : `Speaker separation unavailable: ${stt?.diarization.reason ?? 'checking...'}`}
                </p>
              )}
                  </fieldset>
                )}
                <p className="hint">
                  {useWhisper
                    ? 'Local Whisper mode: the recording is transcribed on this device. The text below is not used.'
                    : input === 'mic'
                      ? 'The recording is not transcribed. The transcript below is used as a stand-in.'
                      : 'Simulated mode: no audio. The transcript below is used directly.'}
                </p>
                <label>
                  <input type="radio" name="src" checked={mode === 'sample'} disabled={locked} onChange={() => setMode('sample')} /> Fictional sample
                </label>
                <select value={sampleId} disabled={mode !== 'sample' || locked} onChange={(e) => setSampleId(e.target.value)} aria-label="Sample transcript">
                  {SAMPLES.map((x) => (
                    <option key={x.id} value={x.id}>{x.title}</option>
                  ))}
                </select>
                <label>
                  <input type="radio" name="src" checked={mode === 'paste'} disabled={locked} onChange={() => setMode('paste')} /> Paste synthetic transcript
                </label>
                <textarea
                  value={pasted}
                  maxLength={MAX_TRANSCRIPT_CHARS}
                  disabled={mode !== 'paste' || locked}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={'[00:05] Speaker A: Let us start.\nSpeaker B: I will send the notes by Friday.'}
                  aria-label="Pasted synthetic transcript"
                />
                <p className="hint">
                  Use made-up text only, one turn per line as "Speaker A: ...". Speaker tags become Echo N and are discarded. Nothing is saved or sent anywhere.
                </p>
              </div>
            ) : !minutes ? (
              <Empty text={state === 'processing' ? 'Conjuring...' : 'Minutes appear here after you stop a recording.'} />
            ) : tab === 'summary' ? (
              <>
                {capture?.source === 'microphone' && (
                  <div className="capture">
                    <strong>🎙 Real audio captured</strong>
                    <span>
                      {fmt(capture.durationMs)} · {size(capture.bytes)} · held in memory, no copy kept
                    </span>
                    {clipUrl ? (
                      <>
                        <audio controls src={clipUrl} />
                        <button className="link" onClick={discardAudio}>
                          Discard audio
                        </button>
                      </>
                    ) : (
                      <span className="hint">Audio discarded.</span>
                    )}
                    {transcribed ? (
                      <p className="ok">
                        Transcribed on this device with whisper.cpp {stt?.model ?? 'base.en'}
                        {sttMs ? ` in ${(sttMs / 1000).toFixed(1)} s` : ''}. {diarText(diar)}
                      </p>
                    ) : (
                      <p className="warn">
                        The audio was NOT transcribed. The transcript and minutes below are SIMULATED from the Source tab.
                      </p>
                    )}
                  </div>
                )}
                <h3>{minutes.title}</h3>
                {noSpeech ? (
                  <Empty text="No speech was detected in this recording, so there is nothing to summarize." />
                ) : (
                  <>
                <p className="hint">Rule-based keyword extraction, not AI. Check it against the transcript.</p>
                <ul className="bullets">
                  {minutes.summary.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                  </>
                )}
              </>
            ) : tab === 'decisions' ? (
              minutes.decisions.length ? (
                <ul className="bullets check">
                  {minutes.decisions.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              ) : (
                <Empty text="No explicit decisions were stated." />
              )
            ) : (
              <>
                {minutes.actions.length === 0 ? (
                  <Empty text="No explicit action items were stated." />
                ) : (
                  <ul className="actions">
                    {minutes.actions.map((a) => (
                      <li key={a.text}>
                        <strong>{a.text}</strong>
                        <div>
                          {a.echoId ? <EchoTag echo={echoOf(a.echoId)} /> : <span className="echo-tag none">Needs owner</span>}{' '}
                          <span className="status-chip">{a.status === 'open' ? 'Open task' : 'Accepted'}</span>{' '}
                          <span className="due">{a.due ? `Due: ${a.due}` : 'No date stated'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {minutes.proposals.length > 0 && (
                  <>
                    <h3 className="sub">Proposed, not accepted</h3>
                    <ul className="actions proposals">
                      {minutes.proposals.map((a) => (
                        <li key={a.text}>
                          <strong>{a.text}</strong>
                          <div>
                            <span className="status-chip">Proposed</span> <span className="due">Nobody accepted this request.</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </div>
          <footer className="panel-foot">
            <span>{speakerNote(result ? result.echoes : null)}</span>
            {TEST_HOOKS && (
              <button className="link" onClick={simulateError}>
                Test error state
              </button>
            )}
          </footer>
        </section>
  );
  const consentEl = consentOpen && (
        <div className="consent" role="dialog" aria-modal="true" aria-labelledby="consent-title">
          <div className="consent-box">
            <h3 id="consent-title">🎙 Use your microphone?</h3>
            <ul>
              <li>BooBrief records audio only while the ghost shows MIC LIVE.</li>
              <li>
                Audio is recorded in memory, is not saved and is never sent anywhere. To transcribe it, a temporary copy is written to your Windows temp folder
                and deleted when transcription finishes, is cancelled or fails (or at next start if BooBrief is force-closed).
              </li>
              <li>It is discarded on Reset, New session or Exit.</li>
              <li>With the speech engine installed, audio is transcribed on this device. Otherwise minutes come from the Source tab text.</li>
              <li>Only record yourself or synthetic speech. Do not record real meetings.</li>
            </ul>
            <div className="consent-actions">
              <button className="btn start" onClick={allowMic} disabled={checkingStt}>
                {checkingStt ? 'Checking speech engine...' : 'Allow for this session'}
              </button>
              <button className="btn ghosty" onClick={() => setConsentOpen(false)}>
                Not now
              </button>
            </div>
          </div>
        </div>
  );

  if (pinMode && pinLayout) {
    const L = pinLayout;
    const above = L.placement === 'above';
    return (
      <div className="pin-root" style={{ ['--panel-max' as string]: `${L.panelMaxHeight}px` }}>
        <div
          ref={wispRef}
          className="wisp-box"
          style={{ left: L.wispLeft, top: L.wispTop, width: L.wispWidth, height: L.wispHeight }}
        >
          {stageEl}
        </div>
        {!reveal && (hint || bubble) && (
          <div
            className={`wisp-hint${bubble ? ' bubble-boo' : ''}`}
            role="status"
            style={above ? { left: L.panelLeft, width: L.panelWidth, bottom: L.wispHeight + L.gap } : { left: L.panelLeft, width: L.panelWidth, top: L.wispHeight + L.gap }}
          >
            {bubble ?? 'Hover over Wisp for meeting controls.'}
          </div>
        )}
        {reveal && (
          <div
            ref={panelRef}
            className={`card pin-panel${above ? ' above' : ' below'}${consentOpen ? ' has-consent' : ''}`}
            style={above ? { left: L.panelLeft, width: L.panelWidth, bottom: L.wispHeight + L.gap, maxHeight: L.panelMaxHeight } : { left: L.panelLeft, width: L.panelWidth, top: L.wispHeight + L.gap, maxHeight: L.panelMaxHeight }}
            onFocusCapture={onPanelFocus}
            onKeyDown={onPanelKey}
            role="region"
            aria-label="Wisp meeting controls"
          >
            {headerEl}
            {inputEl}
            {sttMissingEl}
            {!shortcutOk && <p className="warn shortcut-warn">Ctrl+Alt+B is used by another app. Click Wisp to get keyboard access.</p>}
            {state === 'error' && (
              <p className="warn" role="alert">
                {errorMsg ?? MESSAGES.error} Choose New session to try again, or Reset.
              </p>
            )}
            {controlsEl}
            {expanded && panelEl}
            {consentEl}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`card${expanded ? ' is-expanded' : ''}`}>
      {headerEl}
      {stageEl}
      {inputEl}
      {sttMissingEl}
      {controlsEl}
      {expanded && panelEl}
      {!expanded && <div className="tagline">Less scribbling, more living... spectral energy permitting. BOO!</div>}
      {consentEl}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}
