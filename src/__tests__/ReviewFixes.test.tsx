import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as aiClient from '../ai/client';
import { transcribeWithGemini } from '../ai/geminiProvider';
import { transcribeWithOpenAI } from '../ai/openaiProvider';
import { App } from '../App';
import { IdeaCard } from '../components/IdeaCard';
import { exportBackupJson, importBackupJson } from '../storage/backup';
import * as db from '../storage/db';
import { loadSettings, saveSettings } from '../storage/settings';
import { createAndSyncDump, retrySyncDump } from '../sync/syncDump';
import type { AppSettings, AudioClipRecord, DumpRecord, IdeaCardRecord } from '../types';
import { createVoiceController } from '../voice/voiceController';

const gemSettings: AppSettings = {
  provider: 'gemini',
  geminiApiKey: 'test-key',
  openaiApiKey: '',
  safariContinueDismissed: false,
};

describe('Review fix regression tests', () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.resetDbForTests();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('C1: preserves unsaved brain-dump text across tab switches', async () => {
    const user = userEvent.setup();
    render(<App />);
    const box = screen.getByLabelText(/brain dump input/i);
    await user.type(box, 'Do not lose this thought on tab switch');

    await user.click(screen.getByRole('button', { name: /business/i }));
    await user.click(screen.getByRole('button', { name: /^dump$/i }));

    expect(screen.getByLabelText(/brain dump input/i)).toHaveValue(
      'Do not lose this thought on tab switch',
    );
  });

  it('C2: does not clear composer when local IndexedDB save fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(db, 'saveDump').mockRejectedValueOnce(new Error('QuotaExceededError'));

    render(<App />);
    const box = screen.getByLabelText(/brain dump input/i);
    await user.type(box, 'Keep me if save fails');
    await user.click(screen.getByRole('button', { name: /^sync$/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/could not save/i);
    });
    expect(screen.getByLabelText(/brain dump input/i)).toHaveValue('Keep me if save fails');
  });

  it('C3: guards against concurrent syncs duplicating audio transcripts and cards', async () => {
    let releaseTranscribe!: (val: string) => void;
    const transcribeSpy = vi.spyOn(aiClient, 'transcribeAudioClip').mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseTranscribe = resolve;
        }),
    );
    const analyzeSpy = vi.spyOn(aiClient, 'analyzeDump').mockResolvedValue([
      {
        category: 'business',
        title: 'Unique Idea',
        summary: 'Only once',
        firstSteps: ['Step 1', 'Step 2', 'Step 3'],
      },
    ]);

    const firstPromise = createAndSyncDump({
      rawText: '',
      audioClips: [
        { mimeType: 'audio/mp4', blob: new Blob(['a'], { type: 'audio/mp4' }), durationMs: 2000 },
      ],
      settings: gemSettings,
    });

    await waitFor(() => expect(transcribeSpy).toHaveBeenCalledTimes(1));
    const [saved] = await db.listDumps();
    const secondResult = await retrySyncDump(saved.id, gemSettings);
    expect(secondResult.error).toMatch(/already in progress/i);

    releaseTranscribe('One spoken sentence');
    const firstResult = await firstPromise;

    expect(firstResult.dump.rawText).toBe('One spoken sentence');
    expect(transcribeSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    expect(await db.listAllIdeas()).toHaveLength(1);
  });

  it('C4: Gemini throws AIRequestError on blocked/empty candidates and sync keeps audio clip intact on empty transcript', async () => {
    const clip: AudioClipRecord = {
      id: 'c1',
      dumpId: 'd1',
      mimeType: 'audio/webm;codecs=opus',
      blob: new Blob(['audio'], { type: 'audio/webm;codecs=opus' }),
      durationMs: 4000,
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'clean text' }] } }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: 'ok' }), { status: 200 }),
      );
    await expect(transcribeWithGemini(clip, 'k')).rejects.toThrow(/blocked/i);

    await transcribeWithGemini(clip, 'k');
    const gemBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(gemBody.contents[0].parts[1].inlineData.mimeType).toBe('audio/webm');

    await transcribeWithOpenAI({ ...clip, mimeType: '', blob: new Blob(['x'], { type: 'audio/mp4' }) }, 'sk');
    const form = fetchSpy.mock.calls[2][1]?.body as FormData;
    expect((form.get('file') as File).name).toBe('dump-clip.m4a');

    // Sync keeps audio clip intact if transcription returns empty text on a >= 1s clip
    vi.spyOn(aiClient, 'transcribeAudioClip').mockResolvedValueOnce('   ');
    const res = await createAndSyncDump({
      rawText: '',
      audioClips: [
        { mimeType: 'audio/mp4', blob: new Blob(['voice'], { type: 'audio/mp4' }), durationMs: 4000 },
      ],
      settings: gemSettings,
    });
    expect(res.dump.status).toBe('failed');
    expect(res.dump.audioClipIds).toHaveLength(1);
    expect(await db.getAudioClipsForDump(res.dump.id)).toHaveLength(1);
  });

  it('I1 & I2: voiceController keeps trailing results on stop, respects manual edits, and prevents double getUserMedia', async () => {
    interface FakeSpeech {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((ev: unknown) => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    }
    let inst!: FakeSpeech;
    class FakeSpeechCtor implements FakeSpeech {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: { error?: string }) => void) | null = null;
      onend: (() => void) | null = null;
      constructor() {
        inst = this;
      }
      start() {}
      stop() {
        // Async final flush after stop()
        setTimeout(() => {
          this.onresult?.({
            results: [
              { isFinal: true, 0: { transcript: 'first phrase' } },
              { isFinal: true, 0: { transcript: 'trailing words' } },
            ],
          });
          this.onend?.();
        }, 10);
      }
    }
    vi.useFakeTimers();
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeSpeechCtor;

    let text = 'Start:';
    const ctrl = createVoiceController({
      getText: () => text,
      setText: (n) => {
        text = n;
      },
      onAudioClipReady: vi.fn(),
      onStateChange: vi.fn(),
    });

    await ctrl.start();
    inst.onresult?.({ results: [{ isFinal: true, 0: { transcript: 'first phrase' } }] });
    expect(text).toBe('Start: first phrase');

    // Manual user edit mid-session must not be clobbered
    text = 'Start: EDITED phrase';
    ctrl.stop();
    vi.advanceTimersByTime(20);
    expect(text).toContain('EDITED');
    expect(text).toContain('trailing words');
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;

    // I2: double start while getUserMedia is pending opens stream only once
    class StubMediaRecorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
      }
    }
    const origMR = (globalThis as unknown as Record<string, unknown>).MediaRecorder;
    (globalThis as unknown as Record<string, unknown>).MediaRecorder = StubMediaRecorder;
    let resolveMedia!: (s: MediaStream) => void;
    const stopTrack = vi.fn();
    const gum = vi.fn().mockImplementation(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveMedia = resolve;
        }),
    );
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum } });

    const ctrl2 = createVoiceController({
      getText: () => '',
      setText: vi.fn(),
      onAudioClipReady: vi.fn(),
      onStateChange: vi.fn(),
    });
    const p1 = ctrl2.start();
    const p2 = ctrl2.start();
    ctrl2.stop();
    resolveMedia({ getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream);
    await Promise.all([p1, p2]);
    expect(gum).toHaveBeenCalledTimes(1);
    expect(stopTrack).toHaveBeenCalledTimes(1);
    (globalThis as unknown as Record<string, unknown>).MediaRecorder = origMR;
  });

  it('I3 & I4: recovers stuck syncing dumps on mount and does not clobber real provider on merge backup import', async () => {
    const stuck: DumpRecord = {
      id: 'd-stuck',
      rawText: 'Interrupted mid-sync',
      audioClipIds: [],
      status: 'syncing',
      isDemo: false,
      createdAt: '2026-12-31T09:00:00.000Z',
      updatedAt: '2026-12-31T09:00:00.000Z',
    };
    await db.saveDump(stuck);
    saveSettings({
      provider: 'openai',
      geminiApiKey: '',
      openaiApiKey: 'sk-real',
      safariContinueDismissed: true,
    });

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /all dumps/i }));
    expect(await screen.findByText(/sync was interrupted/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry sync/i })).toBeInTheDocument();

    // Merge import of a demo backup must keep configured OpenAI provider
    const backup = await exportBackupJson('demo');
    await user.click(screen.getByRole('button', { name: /settings/i }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([backup], 'backup.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => backup });
    await user.upload(fileInput, file);
    await waitFor(() => {
      expect(loadSettings().provider).toBe('openai');
    });
  });

  it('I5: backup export strips dangling audioClipIds and compares updatedAt chronologically across timezones', async () => {
    await db.saveDump({
      id: 'd-tz',
      rawText: 'Older UTC',
      audioClipIds: ['clip-missing'],
      status: 'unsynced',
      isDemo: false,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    });

    const exported = JSON.parse(await exportBackupJson('gemini'));
    expect(exported.dumps[0].audioClipIds).toEqual([]);

    // 2026-12-31T03:00:00-08:00 === 2026-12-31T11:00:00Z (newer than 10:00:00Z, even though '03' < '10' as string!)
    await importBackupJson(
      JSON.stringify({
        version: 1,
        exportedAt: '2026-12-31T12:00:00.000Z',
        dumps: [
          {
            id: 'd-tz',
            rawText: 'Newer PST timestamp',
            audioClipIds: [],
            status: 'synced',
            isDemo: false,
            createdAt: '2026-12-31T10:00:00.000Z',
            updatedAt: '2026-12-31T03:00:00-08:00',
          },
        ],
        ideas: [],
        preferences: { provider: 'gemini' },
      }),
      'merge',
    );
    expect((await db.getDump('d-tz'))?.rawText).toBe('Newer PST timestamp');
  });

  it('I8: rapid concurrent toggleIdeaStep calls preserve both toggles', async () => {
    const card: IdeaCardRecord = {
      id: 'c-race',
      dumpId: 'd1',
      category: 'business',
      title: 'Race Test',
      summary: 'Test',
      firstSteps: [
        { id: 's1', text: 'One', done: false },
        { id: 's2', text: 'Two', done: false },
        { id: 's3', text: 'Three', done: false },
      ],
      originalDumpText: 'orig',
      isDemo: false,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    };
    await db.saveIdeaCards([card]);
    await Promise.all([db.toggleIdeaStep('c-race', 's1'), db.toggleIdeaStep('c-race', 's2')]);
    const updated = await db.getIdeaCard('c-race');
    expect(updated?.firstSteps[0].done).toBe(true);
    expect(updated?.firstSteps[1].done).toBe(true);
  });

  it('I9 & I10: IdeaCard keeps unsaved edits on prop refresh and AllDumpsView shows one-tap Re-sync with Real AI on demo dumps', async () => {
    const user = userEvent.setup();
    const baseCard: IdeaCardRecord = {
      id: 'c-edit',
      dumpId: 'd1',
      category: 'business',
      title: 'Original Title',
      summary: 'Sum',
      firstSteps: [
        { id: 's1', text: 'One', done: false },
        { id: 's2', text: 'Two', done: false },
        { id: 's3', text: 'Three', done: false },
      ],
      originalDumpText: 'orig',
      isDemo: false,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    };
    const { rerender } = render(
      <IdeaCard
        card={baseCard}
        onToggleStep={vi.fn()}
        onMoveCategory={vi.fn()}
        onUpdateCard={vi.fn()}
        onDeleteCard={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /edit/i }));
    const input = screen.getByLabelText(/idea title/i);
    await user.clear(input);
    await user.type(input, 'Unsaved WIP');

    // Simulate parent background refresh returning a new card reference
    rerender(
      <IdeaCard
        card={{ ...baseCard, updatedAt: '2026-12-31T10:05:00.000Z' }}
        onToggleStep={vi.fn()}
        onMoveCategory={vi.fn()}
        onUpdateCard={vi.fn()}
        onDeleteCard={vi.fn()}
        onNotify={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/idea title/i)).toHaveValue('Unsaved WIP');

    // I10: AllDumpsView one-tap Re-sync with Real AI for demo dump when real key exists
    await db.saveDump({
      id: 'd-demo',
      rawText: 'Sell handmade ceramic mugs',
      audioClipIds: [],
      status: 'synced',
      isDemo: true,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    });
    saveSettings({
      provider: 'gemini',
      geminiApiKey: 'real-key',
      openaiApiKey: '',
      safariContinueDismissed: true,
    });
    vi.spyOn(aiClient, 'analyzeDump').mockResolvedValueOnce([
      {
        category: 'business',
        title: 'Ceramic Mug Drop',
        summary: 'Real AI summary.',
        firstSteps: ['A', 'B', 'C'],
      },
    ]);

    render(<App />);
    await user.click(screen.getByRole('button', { name: /all dumps/i }));
    const resyncBtn = await screen.findByRole('button', { name: /re-sync with real ai/i });
    await user.click(resyncBtn);
    await waitFor(async () => {
      expect((await db.getDump('d-demo'))?.isDemo).toBe(false);
    });
  });

  it('I5 UI: SettingsSheet Replace warning mentions unsynced audio clips', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /settings/i }));
    const dialog = await screen.findByRole('dialog', { name: /settings/i });
    await user.selectOptions(within(dialog).getByLabelText(/import mode/i), 'replace');
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const valid = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-31T12:00:00.000Z',
      dumps: [],
      ideas: [],
      preferences: { provider: 'gemini' },
    });
    const file = new File([valid], 'b.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => valid });
    await user.upload(fileInput, file);
    expect(await within(dialog).findByText(/unsynced audio clips/i)).toBeInTheDocument();
  });
});
