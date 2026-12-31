import type { StagedAudioClip } from '../sync/syncDump';

export const MAX_CLIP_MS = 300_000;
export const WARNING_THRESHOLD_MS = 30_000;

export type VoiceMode = 'idle' | 'live_speech' | 'recording_audio';

export interface VoiceSnapshot {
  mode: VoiceMode;
  interimText: string;
  elapsedMs: number;
  remainingWarningSeconds: number | null;
  fallbackNotice: string | null;
  error: string | null;
}

export interface VoiceControllerDeps {
  getText: () => string;
  setText: (next: string) => void;
  onAudioClipReady: (clip: StagedAudioClip) => void;
  onStateChange: (snapshot: VoiceSnapshot) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function joinTranscript(baseText: string, addition: string): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return baseText;
  if (!baseText) return cleanAdd;
  if (/\s$/.test(baseText)) return `${baseText}${cleanAdd}`;
  return `${baseText} ${cleanAdd}`;
}

export function createVoiceController(deps: VoiceControllerDeps) {
  let snapshot: VoiceSnapshot = {
    mode: 'idle',
    interimText: '',
    elapsedMs: 0,
    remainingWarningSeconds: null,
    fallbackNotice: null,
    error: null,
  };

  let recognition: SpeechRecognitionLike | null = null;
  let recognitionStopTimer: ReturnType<typeof setTimeout> | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let mediaStream: MediaStream | null = null;
  let audioChunks: Blob[] = [];
  let recordingStartMs = 0;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let capTimer: ReturnType<typeof setTimeout> | null = null;
  let starting = false;
  let cancelledDuringStart = false;
  let disposed = false;

  const emit = (patch: Partial<VoiceSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    if (!disposed) deps.onStateChange(snapshot);
  };

  const clearTimers = () => {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (capTimer) {
      clearTimeout(capTimer);
      capTimer = null;
    }
    if (recognitionStopTimer) {
      clearTimeout(recognitionStopTimer);
      recognitionStopTimer = null;
    }
  };

  const stopStreamTracks = () => {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
  };

  const startAudioRecording = async (fallbackReason?: string) => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      starting = false;
      emit({
        mode: 'idle',
        interimText: '',
        error: 'Voice recording is unavailable here. Use the iPhone keyboard microphone button instead.',
      });
      return;
    }

    starting = true;
    cancelledDuringStart = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed || cancelledDuringStart) {
        for (const t of stream.getTracks()) t.stop();
        starting = false;
        cancelledDuringStart = false;
        return;
      }
      starting = false;
      mediaStream = stream;
      audioChunks = [];
      const chosenMime = pickAudioMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorder = recorder;
      recordingStartMs = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const durationMs = Math.max(0, Date.now() - recordingStartMs);
        const mimeType = recorder.mimeType || chosenMime || 'audio/mp4';
        const blob = new Blob(audioChunks, { type: mimeType });
        audioChunks = [];
        mediaRecorder = null;
        clearTimers();
        stopStreamTracks();
        emit({
          mode: 'idle',
          interimText: '',
          elapsedMs: 0,
          remainingWarningSeconds: null,
        });
        if (!disposed && blob.size > 0) {
          deps.onAudioClipReady({ mimeType, blob, durationMs });
        }
      };

      recorder.start();
      emit({
        mode: 'recording_audio',
        interimText: '',
        elapsedMs: 0,
        remainingWarningSeconds: null,
        fallbackNotice:
          fallbackReason ??
          'Recording audio clip (will transcribe automatically when you tap Sync).',
        error: null,
      });

      tickTimer = setInterval(() => {
        const elapsed = Math.max(0, Date.now() - recordingStartMs);
        const remaining = MAX_CLIP_MS - elapsed;
        const warningSeconds =
          remaining <= WARNING_THRESHOLD_MS ? Math.max(0, Math.ceil(remaining / 1000)) : null;
        emit({ elapsedMs: elapsed, remainingWarningSeconds: warningSeconds });
      }, 1000);

      capTimer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      }, MAX_CLIP_MS);
    } catch (err) {
      starting = false;
      cancelledDuringStart = false;
      stopStreamTracks();
      clearTimers();
      emit({
        mode: 'idle',
        interimText: '',
        error:
          err instanceof Error
            ? `Microphone access failed: ${err.message}`
            : 'Microphone access failed. Use the iPhone keyboard mic instead.',
      });
    }
  };

  const stop = () => {
    if (starting) {
      cancelledDuringStart = true;
    }
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (capTimer) {
      clearTimeout(capTimer);
      capTimer = null;
    }
    if (recognition) {
      const active = recognition;
      try {
        active.stop();
      } catch {
        // ignore stop errors on already-stopped recognition
      }
      // Keep `recognition` assigned briefly so async trailing final `onresult` flushes are not dropped
      if (recognitionStopTimer) clearTimeout(recognitionStopTimer);
      recognitionStopTimer = setTimeout(() => {
        if (recognition === active) {
          recognition = null;
          emit({ mode: 'idle', interimText: '', elapsedMs: 0, remainingWarningSeconds: null });
        }
      }, 1500);
      emit({ mode: 'idle', interimText: '', elapsedMs: 0, remainingWarningSeconds: null });
    }
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
    } else {
      stopStreamTracks();
    }
  };

  const start = async () => {
    if (starting || snapshot.mode !== 'idle') {
      stop();
      return;
    }

    const SpeechCtor = getSpeechCtor();
    if (!SpeechCtor) {
      await startAudioRecording(
        'Live speech isn’t supported here, so recording a voice clip (up to 5 min) instead.',
      );
      return;
    }

    let baseText = deps.getText();
    let lastEmittedText = baseText;
    const finalSegments = new Map<number, string>();
    const committedSegments = new Set<number>();
    let fellBack = false;

    const instance = new SpeechCtor();
    recognition = instance;
    instance.continuous = true;
    instance.interimResults = true;
    instance.lang = 'en-US';

    instance.onresult = (ev) => {
      if (recognition !== instance) return;
      const currentText = deps.getText();
      if (currentText !== lastEmittedText) {
        // User edited the text manually mid-session — preserve their edit and only append new finals
        baseText = currentText;
        lastEmittedText = currentText;
        for (const k of finalSegments.keys()) {
          committedSegments.add(k);
        }
        finalSegments.clear();
      }

      const interimParts: string[] = [];
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const transcript = (res?.[0]?.transcript ?? '').trim();
        if (!transcript) continue;
        if (res.isFinal) {
          if (!committedSegments.has(i)) {
            finalSegments.set(i, transcript);
          }
        } else {
          interimParts.push(transcript);
        }
      }
      const orderedFinal = [...finalSegments.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, val]) => val)
        .join(' ');
      if (orderedFinal) {
        const nextText = joinTranscript(baseText, orderedFinal);
        lastEmittedText = nextText;
        deps.setText(nextText);
      }
      emit({ interimText: interimParts.join(' ') });
    };

    instance.onerror = (ev) => {
      if (recognition !== instance) return;
      const code = ev.error ?? '';
      if (
        code === 'service-not-allowed' ||
        code === 'language-not-supported' ||
        code === 'audio-capture' ||
        code === 'not-allowed'
      ) {
        fellBack = true;
        recognition = null;
        if (recognitionStopTimer) {
          clearTimeout(recognitionStopTimer);
          recognitionStopTimer = null;
        }
        try {
          instance.stop();
        } catch {
          // ignore
        }
        void startAudioRecording(
          'Live dictation was blocked, so switching to audio clip recording (up to 5 min).',
        );
        return;
      }
      emit({ error: `Voice capture error: ${code || 'unknown'}.` });
    };

    instance.onend = () => {
      if (fellBack || recognition !== instance) return;
      recognition = null;
      if (recognitionStopTimer) {
        clearTimeout(recognitionStopTimer);
        recognitionStopTimer = null;
      }
      emit({ mode: 'idle', interimText: '' });
    };

    try {
      emit({
        mode: 'live_speech',
        interimText: '',
        elapsedMs: 0,
        remainingWarningSeconds: null,
        fallbackNotice: null,
        error: null,
      });
      instance.start();
    } catch {
      recognition = null;
      await startAudioRecording(
        'Live speech couldn’t start, so recording a voice clip (up to 5 min) instead.',
      );
    }
  };

  const dispose = () => {
    disposed = true;
    clearTimers();
    if (recognition) {
      const active = recognition;
      recognition = null;
      try {
        active.stop();
      } catch {
        // ignore
      }
    }
    stop();
  };

  return {
    start,
    stop,
    dispose,
    getSnapshot: () => snapshot,
  };
}
