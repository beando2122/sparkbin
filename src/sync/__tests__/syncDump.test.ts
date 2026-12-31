import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAudioClipsForDump,
  getDump,
  listAllIdeas,
  resetDbForTests,
  toggleIdeaStep,
} from '../../storage/db';
import type { AppSettings, ExtractedIdeaDraft } from '../../types';
import * as aiClient from '../../ai/client';
import {
  createAndSyncDump,
  createManualCardFromDump,
  editAndResyncDump,
  retrySyncDump,
} from '../syncDump';

const geminiSettings: AppSettings = {
  provider: 'gemini',
  geminiApiKey: 'test-key',
  openaiApiKey: '',
  safariContinueDismissed: false,
};

const sampleBusinessDraft: ExtractedIdeaDraft = {
  category: 'business',
  title: 'Candle Starter Kit',
  summary: 'Sell weekend DIY candle kits.',
  firstSteps: ['Pick three scents', 'Price jar bundle', 'DM 5 friends'],
};

describe('syncDump coordinator', () => {
  beforeEach(async () => {
    await resetDbForTests();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('persists raw dump before calling AI and keeps dump saved on network failure', async () => {
    const { listDumps } = await import('../../storage/db');
    vi.spyOn(aiClient, 'analyzeDump').mockImplementationOnce(async () => {
      const [saved] = await listDumps();
      expect(saved.status).toBe('syncing');
      expect(saved.rawText).toBe('Keep me safe');
      throw new Error('Network down');
    });

    const result = await createAndSyncDump({
      rawText: 'Keep me safe',
      settings: geminiSettings,
    });

    expect(result.error).toBe('Network down');
    expect(result.dump.status).toBe('failed');
    expect(result.dump.errorMessage).toBe('Network down');
    expect((await getDump(result.dump.id))?.rawText).toBe('Keep me safe');
  });

  it('queues dump as unsynced when offline or when no API key is configured', async () => {
    const analyzeSpy = vi.spyOn(aiClient, 'analyzeDump');

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineResult = await createAndSyncDump({
      rawText: 'Offline idea',
      settings: geminiSettings,
    });
    expect(offlineResult.offlineQueued).toBe(true);
    expect(offlineResult.dump.status).toBe('unsynced');
    expect(analyzeSpy).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const noKeyResult = await createAndSyncDump({
      rawText: 'No key yet',
      settings: { ...geminiSettings, geminiApiKey: '' },
    });
    expect(noKeyResult.needsApiKey).toBe(true);
    expect(noKeyResult.dump.status).toBe('unsynced');
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('sets status synced_empty when AI returns zero ideas and supports manual card creation', async () => {
    vi.spyOn(aiClient, 'analyzeDump').mockResolvedValueOnce([]);
    const result = await createAndSyncDump({
      rawText: 'Buy milk on the way home',
      settings: geminiSettings,
    });
    expect(result.dump.status).toBe('synced_empty');
    expect(result.cards).toEqual([]);

    const manual = await createManualCardFromDump(result.dump.id, {
      category: 'content',
      title: 'Grocery Prep Post',
      summary: 'Turn errand into quick meal prep post.',
      firstSteps: ['Snap bag photo', 'Write list caption', 'Post story'],
    });
    expect(manual.dumpId).toBe(result.dump.id);
    expect(manual.originalDumpText).toBe('Buy milk on the way home');
    expect(await listAllIdeas()).toHaveLength(1);
  });

  it('transcribes queued audio clips in order, appends transcript, and deletes raw audio blobs after success', async () => {
    const transcribeSpy = vi
      .spyOn(aiClient, 'transcribeAudioClip')
      .mockResolvedValueOnce('First clip thought.')
      .mockResolvedValueOnce('Second clip follow-up.');
    vi.spyOn(aiClient, 'analyzeDump').mockResolvedValueOnce([sampleBusinessDraft]);

    const result = await createAndSyncDump({
      rawText: 'Morning walk:',
      audioClips: [
        { mimeType: 'audio/mp4', blob: new Blob(['a'], { type: 'audio/mp4' }), durationMs: 2000 },
        { mimeType: 'audio/mp4', blob: new Blob(['b'], { type: 'audio/mp4' }), durationMs: 3000 },
      ],
      settings: geminiSettings,
    });

    expect(transcribeSpy).toHaveBeenCalledTimes(2);
    expect(result.dump.rawText).toBe('Morning walk: First clip thought. Second clip follow-up.');
    expect(result.dump.audioClipIds).toEqual([]);
    expect(await getAudioClipsForDump(result.dump.id)).toEqual([]);
  });

  it('preserves transcribed clip text and avoids duplicate transcription when summarization fails and user retries (Review Focus #2)', async () => {
    const transcribeSpy = vi
      .spyOn(aiClient, 'transcribeAudioClip')
      .mockResolvedValueOnce('Build a candle kit');
    vi.spyOn(aiClient, 'analyzeDump')
      .mockRejectedValueOnce(new Error('429 rate limit'))
      .mockResolvedValueOnce([sampleBusinessDraft]);

    const first = await createAndSyncDump({
      rawText: '',
      audioClips: [
        { mimeType: 'audio/mp4', blob: new Blob(['clip'], { type: 'audio/mp4' }), durationMs: 1500 },
      ],
      settings: geminiSettings,
    });

    expect(first.dump.status).toBe('failed');
    expect(first.dump.rawText).toBe('Build a candle kit');
    expect(first.dump.audioClipIds).toEqual([]);
    expect(await getAudioClipsForDump(first.dump.id)).toEqual([]);

    const retry = await retrySyncDump(first.dump.id, geminiSettings);
    expect(retry.dump.status).toBe('synced');
    expect(transcribeSpy).toHaveBeenCalledTimes(1);
    expect(retry.dump.rawText).toBe('Build a candle kit');
    expect(retry.cards).toHaveLength(1);
  });

  it('supports editAndResyncDump in both append and replace modes', async () => {
    vi.spyOn(aiClient, 'analyzeDump')
      .mockResolvedValueOnce([sampleBusinessDraft])
      .mockResolvedValueOnce([
        {
          category: 'content',
          title: 'Candle Pour Reel',
          summary: 'Show pouring wax.',
          firstSteps: ['Set tripod', 'Film pour', 'Share reel'],
        },
      ])
      .mockResolvedValueOnce([
        {
          category: 'business',
          title: 'Replaced Candle Offer',
          summary: 'New bundle.',
          firstSteps: ['New 1', 'New 2', 'New 3'],
        },
      ]);

    const initial = await createAndSyncDump({
      rawText: 'Initial candle idea',
      settings: geminiSettings,
    });
    const firstCard = initial.cards[0];
    await toggleIdeaStep(firstCard.id, firstCard.firstSteps[0].id);

    await editAndResyncDump(initial.dump.id, 'Initial candle idea plus reel', 'append', geminiSettings);
    const afterAppend = await listAllIdeas();
    expect(afterAppend).toHaveLength(2);
    expect(afterAppend.find((c) => c.id === firstCard.id)?.firstSteps[0].done).toBe(true);

    await editAndResyncDump(initial.dump.id, 'Only replaced offer', 'replace', geminiSettings);
    const afterReplace = await listAllIdeas();
    expect(afterReplace).toHaveLength(1);
    expect(afterReplace[0].title).toBe('Replaced Candle Offer');
  });
});
