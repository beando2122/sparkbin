import type {
  AIProviderId,
  BackupPayloadV1,
  BinCategory,
  DumpRecord,
  DumpStatus,
  FirstStep,
  IdeaCardRecord,
} from '../types';
import { listAllIdeas, listDumps, openBrainDumpDb } from './db';

export class BackupFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupFormatError';
  }
}

export interface ImportBackupResult {
  mode: 'merge' | 'replace';
  importedDumps: number;
  importedIdeas: number;
  preferences: { provider: AIProviderId };
}

const VALID_STATUSES: DumpStatus[] = ['unsynced', 'syncing', 'synced', 'synced_empty', 'failed'];
const VALID_CATEGORIES: BinCategory[] = ['business', 'content'];
const VALID_PROVIDERS: AIProviderId[] = ['gemini', 'openai', 'demo'];

function normalizeDump(raw: unknown): DumpRecord {
  if (!raw || typeof raw !== 'object') {
    throw new BackupFormatError('Invalid dump record in backup.');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.rawText !== 'string') {
    throw new BackupFormatError('Dump record is missing required id or rawText.');
  }
  if (typeof obj.status !== 'string' || !VALID_STATUSES.includes(obj.status as DumpStatus)) {
    throw new BackupFormatError(`Invalid dump status for ${obj.id}.`);
  }
  const now = new Date().toISOString();
  const createdAt = typeof obj.createdAt === 'string' ? obj.createdAt : now;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : createdAt;
  const dump: DumpRecord = {
    id: obj.id,
    rawText: obj.rawText,
    audioClipIds: Array.isArray(obj.audioClipIds)
      ? obj.audioClipIds.filter((x): x is string => typeof x === 'string')
      : [],
    status: obj.status as DumpStatus,
    isDemo: Boolean(obj.isDemo),
    createdAt,
    updatedAt,
  };
  if (typeof obj.errorMessage === 'string') dump.errorMessage = obj.errorMessage;
  if (typeof obj.syncedAt === 'string') dump.syncedAt = obj.syncedAt;
  return dump;
}

function normalizeStep(raw: unknown, idx: number): FirstStep {
  if (!raw || typeof raw !== 'object') {
    throw new BackupFormatError(`Invalid firstStep at index ${idx}.`);
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string') {
    throw new BackupFormatError(`firstStep at index ${idx} is missing text.`);
  }
  return {
    id: typeof obj.id === 'string' ? obj.id : `step-${idx + 1}`,
    text: obj.text,
    done: Boolean(obj.done),
  };
}

function normalizeIdea(raw: unknown): IdeaCardRecord {
  if (!raw || typeof raw !== 'object') {
    throw new BackupFormatError('Invalid idea card in backup.');
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    typeof obj.dumpId !== 'string' ||
    typeof obj.title !== 'string' ||
    typeof obj.summary !== 'string' ||
    typeof obj.originalDumpText !== 'string'
  ) {
    throw new BackupFormatError('Idea card is missing required text fields.');
  }
  if (typeof obj.category !== 'string' || !VALID_CATEGORIES.includes(obj.category as BinCategory)) {
    throw new BackupFormatError(`Invalid idea category for ${obj.id}.`);
  }
  if (!Array.isArray(obj.firstSteps) || obj.firstSteps.length !== 3) {
    throw new BackupFormatError(`Idea card ${obj.id} must include exactly 3 firstSteps.`);
  }
  const now = new Date().toISOString();
  const createdAt = typeof obj.createdAt === 'string' ? obj.createdAt : now;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : createdAt;
  return {
    id: obj.id,
    dumpId: obj.dumpId,
    category: obj.category as BinCategory,
    title: obj.title,
    summary: obj.summary,
    firstSteps: [
      normalizeStep(obj.firstSteps[0], 0),
      normalizeStep(obj.firstSteps[1], 1),
      normalizeStep(obj.firstSteps[2], 2),
    ],
    originalDumpText: obj.originalDumpText,
    isDemo: Boolean(obj.isDemo),
    createdAt,
    updatedAt,
  };
}

export async function countUnsyncedAudioDumps(): Promise<number> {
  const dumps = await listDumps();
  return dumps.filter((dump) => dump.audioClipIds.length > 0).length;
}

function parseTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export async function exportBackupJson(provider: AIProviderId): Promise<string> {
  const [dumps, ideas] = await Promise.all([listDumps(), listAllIdeas()]);
  const cleanDumps: DumpRecord[] = dumps.map((dump) => {
    const record: DumpRecord = {
      id: dump.id,
      rawText: dump.rawText,
      audioClipIds: [],
      status: dump.status,
      isDemo: dump.isDemo,
      createdAt: dump.createdAt,
      updatedAt: dump.updatedAt,
    };
    if (dump.errorMessage !== undefined) record.errorMessage = dump.errorMessage;
    if (dump.syncedAt !== undefined) record.syncedAt = dump.syncedAt;
    return record;
  });
  const payload: BackupPayloadV1 = {
    version: 1,
    exportedAt: new Date().toISOString(),
    dumps: cleanDumps,
    ideas,
    preferences: { provider },
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(
  jsonText: string,
  mode: 'merge' | 'replace',
): Promise<ImportBackupResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new BackupFormatError('Backup file is not valid JSON.');
  }

  if (!raw || typeof raw !== 'object') {
    throw new BackupFormatError('Backup file must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new BackupFormatError('Unsupported backup version (expected version 1).');
  }
  if (!Array.isArray(obj.dumps) || !Array.isArray(obj.ideas)) {
    throw new BackupFormatError('Backup file must contain dumps and ideas arrays.');
  }

  const dumps = obj.dumps.map(normalizeDump);
  const ideas = obj.ideas.map(normalizeIdea);
  const rawPrefs =
    obj.preferences && typeof obj.preferences === 'object'
      ? (obj.preferences as Record<string, unknown>)
      : {};
  const provider: AIProviderId =
    typeof rawPrefs.provider === 'string' && VALID_PROVIDERS.includes(rawPrefs.provider as AIProviderId)
      ? (rawPrefs.provider as AIProviderId)
      : 'gemini';

  const db = await openBrainDumpDb();
  const tx = db.transaction(['dumps', 'ideas', 'audioClips'], 'readwrite');
  const dumpStore = tx.objectStore('dumps');
  const ideaStore = tx.objectStore('ideas');
  const clipStore = tx.objectStore('audioClips');

  let importedDumps = 0;
  let importedIdeas = 0;

  if (mode === 'replace') {
    await dumpStore.clear();
    await ideaStore.clear();
    await clipStore.clear();
    for (const dump of dumps) {
      await dumpStore.put({ ...dump, audioClipIds: [] });
      importedDumps += 1;
    }
    for (const idea of ideas) {
      await ideaStore.put(idea);
      importedIdeas += 1;
    }
  } else {
    for (const incoming of dumps) {
      const existing = await dumpStore.get(incoming.id);
      if (!existing) {
        await dumpStore.put({ ...incoming, audioClipIds: [] });
        importedDumps += 1;
        continue;
      }
      const incomingIsNewer = parseTimestamp(incoming.updatedAt) >= parseTimestamp(existing.updatedAt);
      const localClipKeys = await clipStore.index('by-dumpId').getAllKeys(incoming.id);
      const validLocalClipIds = existing.audioClipIds.filter((id) => localClipKeys.includes(id));
      if (incomingIsNewer) {
        await dumpStore.put({
          ...incoming,
          audioClipIds: validLocalClipIds,
        });
        importedDumps += 1;
      }
    }

    for (const incoming of ideas) {
      const existing = await ideaStore.get(incoming.id);
      if (!existing || parseTimestamp(incoming.updatedAt) >= parseTimestamp(existing.updatedAt)) {
        await ideaStore.put(incoming);
        importedIdeas += 1;
      }
    }
  }

  await tx.done;
  return {
    mode,
    importedDumps,
    importedIdeas,
    preferences: { provider },
  };
}
