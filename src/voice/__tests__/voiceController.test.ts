import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StagedAudioClip } from '../../sync/syncDump';
import { createVoiceController, MAX_CLIP_MS, type VoiceSnapshot } from '../voiceController';

interface FakeSpeechInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: unknown) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

class FakeMediaRecorder {
  static isTypeSupported = vi.fn((mime: string) => mime === 'audio/mp4');
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(_stream: MediaStream, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? '';
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['audio-data'], { type: this.mimeType || 'audio/mp4' }) });
    this.onstop?.();
  }
}

function makeFakeStream(): { stream: MediaStream; stopTrack: ReturnType<typeof vi.fn> } {
  const stopTrack = vi.fn();
  const stream = {
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream;
  return { stream, stopTrack };
}

describe('voiceController', () => {
  const origSpeech = (window as unknown as Record<string, unknown>).SpeechRecognition;
  const origWebkitSpeech = (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  const origMediaRecorder = (globalThis as unknown as Record<string, unknown>).MediaRecorder;
  const origMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    vi.useFakeTimers();
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    FakeMediaRecorder.isTypeSupported.mockImplementation((mime: string) => mime === 'audio/mp4');
    (globalThis as unknown as Record<string, unknown>).MediaRecorder = FakeMediaRecorder;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window as unknown as Record<string, unknown>).SpeechRecognition = origSpeech;
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = origWebkitSpeech;
    (globalThis as unknown as Record<string, unknown>).MediaRecorder = origMediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: origMediaDevices });
  });

  it('preserves pre-typed text and avoids duplicating cumulative webkitSpeechRecognition final results (Review Focus #3)', async () => {
    const instances: FakeSpeechInstance[] = [];
    class FakeWebkitSpeech implements FakeSpeechInstance {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      constructor() {
        instances.push(this);
      }
      start() {}
      stop() {
        this.onend?.();
      }
    }
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeWebkitSpeech;

    let text = 'Note: ';
    let latestSnap: VoiceSnapshot | null = null;
    const ctrl = createVoiceController({
      getText: () => text,
      setText: (next) => {
        text = next;
      },
      onAudioClipReady: vi.fn(),
      onStateChange: (snap) => {
        latestSnap = snap;
      },
    });

    await ctrl.start();
    const s1 = instances[0];
    expect(latestSnap!.mode).toBe('live_speech');

    s1.onresult?.({
      results: [{ isFinal: false, 0: { transcript: 'launch' } }],
    });
    expect(latestSnap!.interimText).toBe('launch');
    expect(text).toBe('Note: ');

    s1.onresult?.({
      results: [{ isFinal: true, 0: { transcript: 'launch matcha' } }],
    });
    s1.onresult?.({
      results: [
        { isFinal: true, 0: { transcript: 'launch matcha' } },
        { isFinal: true, 0: { transcript: 'and film a reel' } },
      ],
    });
    expect(text).toBe('Note: launch matcha and film a reel');
    ctrl.stop();

    await ctrl.start();
    const s2 = instances[1];
    s2.onresult?.({
      results: [{ isFinal: true, 0: { transcript: 'tomorrow' } }],
    });
    ctrl.stop();
    expect(text).toBe('Note: launch matcha and film a reel tomorrow');
  });

  it('falls back automatically to MediaRecorder preferring audio/mp4 when SpeechRecognition is missing', async () => {
    const { stream, stopTrack } = makeFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const clips: StagedAudioClip[] = [];
    let snap: VoiceSnapshot | null = null;
    const ctrl = createVoiceController({
      getText: () => '',
      setText: vi.fn(),
      onAudioClipReady: (clip) => clips.push(clip),
      onStateChange: (s) => {
        snap = s;
      },
    });

    await ctrl.start();
    expect(snap!.mode).toBe('recording_audio');
    expect(snap!.fallbackNotice).toBeTruthy();

    vi.advanceTimersByTime(4000);
    ctrl.stop();

    expect(clips).toHaveLength(1);
    expect(clips[0].mimeType).toBe('audio/mp4');
    expect(clips[0].durationMs).toBeGreaterThanOrEqual(4000);
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(snap!.mode).toBe('idle');
  });

  it('falls back to MediaRecorder when live speech emits service-not-allowed or language-not-supported', async () => {
    const { stream } = makeFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    let activeSpeech: FakeSpeechInstance | null = null;
    class FakeSpeech implements FakeSpeechInstance {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      constructor() {
        activeSpeech = this;
      }
      start() {}
      stop() {}
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeSpeech;

    let snap: VoiceSnapshot | null = null;
    const ctrl = createVoiceController({
      getText: () => '',
      setText: vi.fn(),
      onAudioClipReady: vi.fn(),
      onStateChange: (s) => {
        snap = s;
      },
    });

    await ctrl.start();
    expect(snap!.mode).toBe('live_speech');
    activeSpeech!.onerror?.({ error: 'service-not-allowed' });
    await vi.waitFor(() => {
      expect(snap!.mode).toBe('recording_audio');
    });
    ctrl.dispose();
  });

  it('shows 30-second countdown warning at 270s and auto-stops at 300s producing clip', async () => {
    const { stream } = makeFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const clips: StagedAudioClip[] = [];
    let snap: VoiceSnapshot | null = null;
    const ctrl = createVoiceController({
      getText: () => '',
      setText: vi.fn(),
      onAudioClipReady: (clip) => clips.push(clip),
      onStateChange: (s) => {
        snap = s;
      },
    });

    await ctrl.start();
    vi.advanceTimersByTime(270_000);
    expect(snap!.remainingWarningSeconds).toBe(30);

    vi.advanceTimersByTime(30_000);
    expect(snap!.mode).toBe('idle');
    expect(clips).toHaveLength(1);
    expect(clips[0].durationMs).toBeGreaterThanOrEqual(MAX_CLIP_MS);
  });
});
