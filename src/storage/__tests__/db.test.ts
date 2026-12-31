import { beforeEach, describe, expect, it } from 'vitest';
import type { AudioClipRecord, DumpRecord, IdeaCardRecord } from '../../types';
import {
  clearDemoData,
  deleteDump,
  getAudioClipsForDump,
  getDump,
  getIdeaCard,
  listDumps,
  listIdeasByCategory,
  moveIdeaCategory,
  resetDbForTests,
  saveAudioClip,
  saveDump,
  saveIdeaCards,
  toggleIdeaStep,
} from '../db';

function makeDump(overrides: Partial<DumpRecord> = {}): DumpRecord {
  return {
    id: 'dump-1',
    rawText: 'Build a matcha cart',
    audioClipIds: [],
    status: 'synced',
    isDemo: false,
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
    ...overrides,
  };
}

function makeCard(overrides: Partial<IdeaCardRecord> = {}): IdeaCardRecord {
  return {
    id: 'card-1',
    dumpId: 'dump-1',
    category: 'business',
    title: 'Matcha Pop-Up Cart',
    summary: 'Weekend mobile matcha cart.',
    firstSteps: [
      { id: 's1', text: 'Check permits', done: false },
      { id: 's2', text: 'Price cart', done: false },
      { id: 's3', text: 'Message markets', done: false },
    ],
    originalDumpText: 'Build a matcha cart',
    isDemo: false,
    createdAt: '2026-12-31T10:01:00.000Z',
    updatedAt: '2026-12-31T10:01:00.000Z',
    ...overrides,
  };
}

function makeClip(overrides: Partial<AudioClipRecord> = {}): AudioClipRecord {
  return {
    id: 'clip-1',
    dumpId: 'dump-1',
    mimeType: 'audio/mp4',
    blob: new Blob(['audio'], { type: 'audio/mp4' }),
    durationMs: 4000,
    createdAt: '2026-12-31T10:00:01.000Z',
    ...overrides,
  };
}

describe('IndexedDB repository', () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it('saves and lists dumps newest-first and preserves audio clip ordering', async () => {
    await saveDump(makeDump({ id: 'd-old', createdAt: '2026-12-31T08:00:00.000Z' }));
    await saveDump(makeDump({ id: 'd-new', createdAt: '2026-12-31T11:00:00.000Z' }));
    await saveAudioClip(makeClip({ id: 'c2', dumpId: 'd-old', createdAt: '2026-12-31T08:00:05.000Z' }));
    await saveAudioClip(makeClip({ id: 'c1', dumpId: 'd-old', createdAt: '2026-12-31T08:00:01.000Z' }));

    const dumps = await listDumps();
    expect(dumps.map((d) => d.id)).toEqual(['d-new', 'd-old']);

    const clips = await getAudioClipsForDump('d-old');
    expect(clips.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('keeps linked cards intact with snapshotted originalDumpText when deleting a dump by default', async () => {
    await saveDump(makeDump({ id: 'dump-1', audioClipIds: ['clip-1'] }));
    await saveAudioClip(makeClip({ id: 'clip-1', dumpId: 'dump-1' }));
    await saveIdeaCards([makeCard({ id: 'card-1', dumpId: 'dump-1', originalDumpText: 'Original words' })]);

    await deleteDump('dump-1');

    expect(await getDump('dump-1')).toBeUndefined();
    expect(await getAudioClipsForDump('dump-1')).toEqual([]);
    const card = await getIdeaCard('card-1');
    expect(card?.originalDumpText).toBe('Original words');
  });

  it('cascade-deletes linked cards when deleteLinkedCards is true', async () => {
    await saveDump(makeDump({ id: 'dump-1' }));
    await saveIdeaCards([makeCard({ id: 'card-1', dumpId: 'dump-1' })]);

    await deleteDump('dump-1', { deleteLinkedCards: true });

    expect(await getDump('dump-1')).toBeUndefined();
    expect(await getIdeaCard('card-1')).toBeUndefined();
  });

  it('toggles individual firstSteps, flips category, and clears only demo records', async () => {
    await saveDump(makeDump({ id: 'd-real', isDemo: false }));
    await saveDump(makeDump({ id: 'd-demo', isDemo: true, audioClipIds: ['c-demo'] }));
    await saveAudioClip(makeClip({ id: 'c-demo', dumpId: 'd-demo' }));
    await saveIdeaCards([
      makeCard({ id: 'c-real', dumpId: 'd-real', category: 'business', isDemo: false }),
      makeCard({ id: 'c-demo-card', dumpId: 'd-demo', category: 'content', isDemo: true }),
    ]);

    const toggled = await toggleIdeaStep('c-real', 's1');
    expect(toggled.firstSteps[0].done).toBe(true);
    expect(toggled.firstSteps[1].done).toBe(false);

    const moved = await moveIdeaCategory('c-real', 'content');
    expect(moved.category).toBe('content');
    expect((await listIdeasByCategory('content')).map((c) => c.id)).toContain('c-real');

    const cleared = await clearDemoData();
    expect(cleared).toEqual({ deletedDumps: 1, deletedIdeas: 1 });
    expect(await getDump('d-real')).toBeDefined();
    expect(await getDump('d-demo')).toBeUndefined();
    expect(await getAudioClipsForDump('d-demo')).toEqual([]);
    expect(await getIdeaCard('c-real')).toBeDefined();
    expect(await getIdeaCard('c-demo-card')).toBeUndefined();
  });
});
