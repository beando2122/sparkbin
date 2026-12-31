import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AudioClipRecord, BinCategory, DumpRecord, IdeaCardRecord } from '../types';

export const DB_NAME = 'sparkbin-db';
export const DB_VERSION = 1;

export interface BrainDumpSchema extends DBSchema {
  dumps: {
    key: string;
    value: DumpRecord;
  };
  ideas: {
    key: string;
    value: IdeaCardRecord;
    indexes: {
      'by-category': BinCategory;
      'by-dumpId': string;
    };
  };
  audioClips: {
    key: string;
    value: AudioClipRecord;
    indexes: {
      'by-dumpId': string;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<BrainDumpSchema>> | null = null;

function sortNewestFirst<T extends { createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function sortOldestFirst<T extends { createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function openBrainDumpDb(): Promise<IDBPDatabase<BrainDumpSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<BrainDumpSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('dumps')) {
          db.createObjectStore('dumps', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('ideas')) {
          const ideaStore = db.createObjectStore('ideas', { keyPath: 'id' });
          ideaStore.createIndex('by-category', 'category');
          ideaStore.createIndex('by-dumpId', 'dumpId');
        }
        if (!db.objectStoreNames.contains('audioClips')) {
          const clipStore = db.createObjectStore('audioClips', { keyPath: 'id' });
          clipStore.createIndex('by-dumpId', 'dumpId');
        }
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function resetDbForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
}

export async function saveDump(dump: DumpRecord): Promise<void> {
  const db = await openBrainDumpDb();
  await db.put('dumps', dump);
}

export async function getDump(id: string): Promise<DumpRecord | undefined> {
  const db = await openBrainDumpDb();
  return db.get('dumps', id);
}

export async function listDumps(): Promise<DumpRecord[]> {
  const db = await openBrainDumpDb();
  return sortNewestFirst(await db.getAll('dumps'));
}

export async function updateDump(id: string, patch: Partial<DumpRecord>): Promise<DumpRecord> {
  const db = await openBrainDumpDb();
  const existing = await db.get('dumps', id);
  if (!existing) throw new Error(`Dump not found: ${id}`);
  const next: DumpRecord = {
    ...existing,
    ...patch,
    id: existing.id,
    updatedAt: new Date().toISOString(),
  };
  await db.put('dumps', next);
  return next;
}

export async function deleteDump(
  id: string,
  options: { deleteLinkedCards?: boolean } = {},
): Promise<void> {
  const { deleteLinkedCards = false } = options;
  const db = await openBrainDumpDb();
  const storeNames: Array<'dumps' | 'ideas' | 'audioClips'> = deleteLinkedCards
    ? ['dumps', 'ideas', 'audioClips']
    : ['dumps', 'audioClips'];
  const tx = db.transaction(storeNames, 'readwrite');

  await tx.objectStore('dumps').delete(id);

  const clipIndex = tx.objectStore('audioClips').index('by-dumpId');
  const clipKeys = await clipIndex.getAllKeys(id);
  for (const key of clipKeys) {
    await tx.objectStore('audioClips').delete(key);
  }

  if (deleteLinkedCards) {
    const ideaIndex = tx.objectStore('ideas').index('by-dumpId');
    const ideaKeys = await ideaIndex.getAllKeys(id);
    for (const key of ideaKeys) {
      await tx.objectStore('ideas').delete(key);
    }
  }

  await tx.done;
}

export async function saveAudioClip(clip: AudioClipRecord): Promise<void> {
  const db = await openBrainDumpDb();
  await db.put('audioClips', clip);
}

export async function getAudioClipsForDump(dumpId: string): Promise<AudioClipRecord[]> {
  const db = await openBrainDumpDb();
  return sortOldestFirst(await db.getAllFromIndex('audioClips', 'by-dumpId', dumpId));
}

export async function deleteAudioClip(id: string): Promise<void> {
  const db = await openBrainDumpDb();
  await db.delete('audioClips', id);
}

export async function saveIdeaCards(cards: IdeaCardRecord[]): Promise<void> {
  if (cards.length === 0) return;
  const db = await openBrainDumpDb();
  const tx = db.transaction('ideas', 'readwrite');
  for (const card of cards) {
    await tx.store.put(card);
  }
  await tx.done;
}

export async function getIdeaCard(id: string): Promise<IdeaCardRecord | undefined> {
  const db = await openBrainDumpDb();
  return db.get('ideas', id);
}

export async function listAllIdeas(): Promise<IdeaCardRecord[]> {
  const db = await openBrainDumpDb();
  return sortNewestFirst(await db.getAll('ideas'));
}

export async function listIdeasByCategory(category: BinCategory): Promise<IdeaCardRecord[]> {
  const db = await openBrainDumpDb();
  return sortNewestFirst(await db.getAllFromIndex('ideas', 'by-category', category));
}

export async function updateIdeaCard(
  id: string,
  patch: Partial<IdeaCardRecord>,
): Promise<IdeaCardRecord> {
  const db = await openBrainDumpDb();
  const existing = await db.get('ideas', id);
  if (!existing) throw new Error(`Idea card not found: ${id}`);
  const next: IdeaCardRecord = {
    ...existing,
    ...patch,
    id: existing.id,
    updatedAt: new Date().toISOString(),
  };
  await db.put('ideas', next);
  return next;
}

export async function commitClipTranscript(
  dumpId: string,
  clipId: string,
  transcript: string,
): Promise<DumpRecord> {
  const db = await openBrainDumpDb();
  const tx = db.transaction(['dumps', 'audioClips'], 'readwrite');
  const dumpStore = tx.objectStore('dumps');
  const existing = await dumpStore.get(dumpId);
  if (!existing) {
    await tx.done;
    throw new Error(`Dump not found: ${dumpId}`);
  }
  const cleanAdd = transcript.trim();
  const cleanExisting = existing.rawText.trim();
  const nextRawText = !cleanAdd
    ? existing.rawText
    : !cleanExisting
      ? cleanAdd
      : `${cleanExisting} ${cleanAdd}`;
  const nextDump: DumpRecord = {
    ...existing,
    rawText: nextRawText,
    audioClipIds: existing.audioClipIds.filter((id) => id !== clipId),
    updatedAt: new Date().toISOString(),
  };
  await dumpStore.put(nextDump);
  await tx.objectStore('audioClips').delete(clipId);
  await tx.done;
  return nextDump;
}

export async function toggleIdeaStep(cardId: string, stepId: string): Promise<IdeaCardRecord> {
  const db = await openBrainDumpDb();
  const tx = db.transaction('ideas', 'readwrite');
  const existing = await tx.store.get(cardId);
  if (!existing) {
    await tx.done;
    throw new Error(`Idea card not found: ${cardId}`);
  }
  const firstSteps = existing.firstSteps.map((step) =>
    step.id === stepId ? { ...step, done: !step.done } : step,
  ) as IdeaCardRecord['firstSteps'];
  const next: IdeaCardRecord = {
    ...existing,
    firstSteps,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function moveIdeaCategory(cardId: string, target: BinCategory): Promise<IdeaCardRecord> {
  return updateIdeaCard(cardId, { category: target });
}

export async function deleteIdeaCard(id: string): Promise<void> {
  const db = await openBrainDumpDb();
  await db.delete('ideas', id);
}

export async function deleteIdeasForDump(dumpId: string): Promise<void> {
  const db = await openBrainDumpDb();
  const tx = db.transaction('ideas', 'readwrite');
  const keys = await tx.store.index('by-dumpId').getAllKeys(dumpId);
  for (const key of keys) {
    await tx.store.delete(key);
  }
  await tx.done;
}

export async function clearDemoData(): Promise<{ deletedDumps: number; deletedIdeas: number }> {
  const db = await openBrainDumpDb();
  const tx = db.transaction(['dumps', 'ideas', 'audioClips'], 'readwrite');
  const dumps = await tx.objectStore('dumps').getAll();
  const ideas = await tx.objectStore('ideas').getAll();

  let deletedDumps = 0;
  for (const dump of dumps) {
    if (dump.isDemo) {
      await tx.objectStore('dumps').delete(dump.id);
      const clipKeys = await tx.objectStore('audioClips').index('by-dumpId').getAllKeys(dump.id);
      for (const clipKey of clipKeys) {
        await tx.objectStore('audioClips').delete(clipKey);
      }
      deletedDumps += 1;
    }
  }

  let deletedIdeas = 0;
  for (const idea of ideas) {
    if (idea.isDemo) {
      await tx.objectStore('ideas').delete(idea.id);
      deletedIdeas += 1;
    }
  }

  await tx.done;
  return { deletedDumps, deletedIdeas };
}
