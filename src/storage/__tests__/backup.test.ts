import { beforeEach, describe, expect, it } from 'vitest';
import type { BackupPayloadV1, DumpRecord, IdeaCardRecord } from '../../types';
import { BackupFormatError, countUnsyncedAudioDumps, exportBackupJson, importBackupJson } from '../backup';
import {
  getDump,
  listAllIdeas,
  listDumps,
  resetDbForTests,
  saveAudioClip,
  saveDump,
  saveIdeaCards,
} from '../db';

function makeDump(overrides: Partial<DumpRecord> = {}): DumpRecord {
  return {
    id: 'd1',
    rawText: 'Initial draft',
    audioClipIds: [],
    status: 'unsynced',
    isDemo: false,
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
    ...overrides,
  };
}

function makeCard(overrides: Partial<IdeaCardRecord> = {}): IdeaCardRecord {
  return {
    id: 'c1',
    dumpId: 'd1',
    category: 'content',
    title: 'Behind the Scenes Reel',
    summary: 'Film a 30-second prep reel.',
    firstSteps: [
      { id: 's1', text: 'Write hook', done: false },
      { id: 's2', text: 'Film setup', done: false },
      { id: 's3', text: 'Post caption', done: false },
    ],
    originalDumpText: 'Initial draft',
    isDemo: false,
    createdAt: '2026-12-31T10:01:00.000Z',
    updatedAt: '2026-12-31T10:01:00.000Z',
    ...overrides,
  };
}

describe('text-only JSON backup', () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it('exports version 1 text-only JSON excluding API keys and audio blobs', async () => {
    await saveDump(makeDump({ id: 'd1', audioClipIds: ['clip-1'] }));
    await saveAudioClip({
      id: 'clip-1',
      dumpId: 'd1',
      mimeType: 'audio/mp4',
      blob: new Blob(['bytes'], { type: 'audio/mp4' }),
      durationMs: 2500,
      createdAt: '2026-12-31T10:00:01.000Z',
    });
    await saveIdeaCards([makeCard()]);

    expect(await countUnsyncedAudioDumps()).toBe(1);

    const json = await exportBackupJson('gemini');
    expect(json).not.toContain('geminiApiKey');
    expect(json).not.toContain('openaiApiKey');
    expect(json).not.toContain('"blob"');

    const parsed = JSON.parse(json) as BackupPayloadV1;
    expect(parsed.version).toBe(1);
    expect(parsed.preferences).toEqual({ provider: 'gemini' });
    expect(parsed.dumps).toHaveLength(1);
    expect(parsed.ideas).toHaveLength(1);
  });

  it('merges by id using newer updatedAt and preserves local audioClipIds on unsynced dumps', async () => {
    await saveDump(
      makeDump({
        id: 'd1',
        rawText: 'Local older text',
        audioClipIds: ['c1'],
        updatedAt: '2026-12-31T10:00:00.000Z',
      }),
    );
    await saveAudioClip({
      id: 'c1',
      dumpId: 'd1',
      mimeType: 'audio/mp4',
      blob: new Blob(['audio'], { type: 'audio/mp4' }),
      durationMs: 1000,
      createdAt: '2026-12-31T10:00:01.000Z',
    });

    const incoming: BackupPayloadV1 = {
      version: 1,
      exportedAt: '2026-12-31T12:05:00.000Z',
      dumps: [
        makeDump({
          id: 'd1',
          rawText: 'Newer imported text',
          audioClipIds: [],
          updatedAt: '2026-12-31T12:00:00.000Z',
        }),
        makeDump({
          id: 'd2',
          rawText: 'Second imported dump',
          audioClipIds: [],
          createdAt: '2026-12-31T11:00:00.000Z',
          updatedAt: '2026-12-31T11:00:00.000Z',
        }),
      ],
      ideas: [makeCard({ id: 'card-new', dumpId: 'd2' })],
      preferences: { provider: 'openai' },
    };

    const result = await importBackupJson(JSON.stringify(incoming), 'merge');
    expect(result.importedDumps).toBe(2);
    expect(result.importedIdeas).toBe(1);

    const d1 = await getDump('d1');
    expect(d1?.rawText).toBe('Newer imported text');
    expect(d1?.audioClipIds).toEqual(['c1']);
    expect((await listDumps()).map((d) => d.id)).toEqual(['d2', 'd1']);
    expect(await listAllIdeas()).toHaveLength(1);
  });

  it('replaces all local dumps and ideas when mode is replace', async () => {
    await saveDump(makeDump({ id: 'local-only' }));
    await saveIdeaCards([makeCard({ id: 'local-card', dumpId: 'local-only' })]);

    const incoming: BackupPayloadV1 = {
      version: 1,
      exportedAt: '2026-12-31T12:00:00.000Z',
      dumps: [makeDump({ id: 'fresh-dump', rawText: 'Fresh' })],
      ideas: [makeCard({ id: 'fresh-card', dumpId: 'fresh-dump' })],
      preferences: { provider: 'demo' },
    };

    await importBackupJson(JSON.stringify(incoming), 'replace');
    expect((await listDumps()).map((d) => d.id)).toEqual(['fresh-dump']);
    expect((await listAllIdeas()).map((c) => c.id)).toEqual(['fresh-card']);
  });

  it('rejects corrupt JSON or wrong version without mutating IndexedDB, and ignores stray API key fields', async () => {
    await saveDump(makeDump({ id: 'safe-dump', rawText: 'Must stay' }));

    await expect(importBackupJson('not json', 'replace')).rejects.toThrow(BackupFormatError);
    await expect(importBackupJson(JSON.stringify({ version: 2, dumps: [], ideas: [] }), 'replace')).rejects.toThrow(
      BackupFormatError,
    );

    expect((await listDumps()).map((d) => d.id)).toEqual(['safe-dump']);

    const withSecret = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-31T12:00:00.000Z',
      geminiApiKey: 'secret-should-be-ignored',
      openaiApiKey: 'another-secret',
      dumps: [makeDump({ id: 'd-clean' })],
      ideas: [],
      preferences: { provider: 'gemini', geminiApiKey: 'nested-secret' },
    });

    const result = await importBackupJson(withSecret, 'merge');
    expect(result.preferences).toEqual({ provider: 'gemini' });
    expect('geminiApiKey' in result).toBe(false);
    expect('geminiApiKey' in result.preferences).toBe(false);
    expect(await getDump('safe-dump')).toBeDefined();
    expect(await getDump('d-clean')).toBeDefined();
  });
});
