import { analyzeDump, MissingApiKeyError, transcribeAudioClip } from '../ai/client';
import {
  commitClipTranscript,
  deleteIdeasForDump,
  getAudioClipsForDump,
  getDump,
  saveAudioClip,
  saveDump,
  saveIdeaCards,
  updateDump,
} from '../storage/db';
import { getActiveApiKey } from '../storage/settings';
import type {
  AppSettings,
  AudioClipRecord,
  DumpRecord,
  ExtractedIdeaDraft,
  IdeaCardRecord,
} from '../types';

export interface StagedAudioClip {
  mimeType: string;
  blob: Blob;
  durationMs: number;
}

export interface SyncResult {
  dump: DumpRecord;
  cards: IdeaCardRecord[];
  offlineQueued: boolean;
  needsApiKey: boolean;
  error?: string;
}

const inFlightSyncIds = new Set<string>();

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function buildIdeaCard(
  dumpId: string,
  originalDumpText: string,
  draft: ExtractedIdeaDraft,
  isDemo: boolean,
): IdeaCardRecord {
  const now = new Date().toISOString();
  const cardId = makeId('idea');
  return {
    id: cardId,
    dumpId,
    category: draft.category,
    title: draft.title,
    summary: draft.summary,
    firstSteps: [
      { id: `${cardId}-s1`, text: draft.firstSteps[0], done: false },
      { id: `${cardId}-s2`, text: draft.firstSteps[1], done: false },
      { id: `${cardId}-s3`, text: draft.firstSteps[2], done: false },
    ],
    originalDumpText,
    isDemo,
    createdAt: now,
    updatedAt: now,
  };
}

async function runSyncForDump(
  dumpId: string,
  settings: AppSettings,
  resyncMode: 'append' | 'replace',
): Promise<SyncResult> {
  const initialDump = await getDump(dumpId);
  if (!initialDump) {
    throw new Error(`Dump not found: ${dumpId}`);
  }

  if (inFlightSyncIds.has(dumpId)) {
    return {
      dump: initialDump,
      cards: [],
      offlineQueued: false,
      needsApiKey: false,
      error: 'Sync is already in progress for this dump.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      dump: initialDump,
      cards: [],
      offlineQueued: true,
      needsApiKey: false,
    };
  }

  if (settings.provider !== 'demo' && !getActiveApiKey(settings)) {
    return {
      dump: initialDump,
      cards: [],
      offlineQueued: false,
      needsApiKey: true,
    };
  }

  inFlightSyncIds.add(dumpId);
  let currentDump = await updateDump(dumpId, {
    status: 'syncing',
    errorMessage: undefined,
  });

  try {
    const clips = await getAudioClipsForDump(dumpId);
    for (const clip of clips) {
      if (!currentDump.audioClipIds.includes(clip.id)) continue;
      const transcript = await transcribeAudioClip(clip, settings);
      if (!transcript.trim() && clip.durationMs >= 1000) {
        throw new Error(
          'Transcription returned empty text — your voice clip was kept safe. Please retry.',
        );
      }
      currentDump = await commitClipTranscript(dumpId, clip.id, transcript);
    }

    if (!currentDump.rawText.trim()) {
      currentDump = await updateDump(dumpId, {
        status: 'synced_empty',
        isDemo: settings.provider === 'demo',
        syncedAt: new Date().toISOString(),
        errorMessage: undefined,
      });
      return {
        dump: currentDump,
        cards: [],
        offlineQueued: false,
        needsApiKey: false,
      };
    }

    const drafts = await analyzeDump(currentDump.rawText, settings);
    if (resyncMode === 'replace') {
      await deleteIdeasForDump(dumpId);
    }

    const isDemo = settings.provider === 'demo';
    const cards = drafts.map((draft) =>
      buildIdeaCard(dumpId, currentDump.rawText, draft, isDemo),
    );
    await saveIdeaCards(cards);

    currentDump = await updateDump(dumpId, {
      status: cards.length > 0 ? 'synced' : 'synced_empty',
      isDemo,
      syncedAt: new Date().toISOString(),
      errorMessage: undefined,
    });

    return {
      dump: currentDump,
      cards,
      offlineQueued: false,
      needsApiKey: false,
    };
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      currentDump = await updateDump(dumpId, {
        status: 'unsynced',
        errorMessage: undefined,
      });
      return {
        dump: currentDump,
        cards: [],
        offlineQueued: false,
        needsApiKey: true,
      };
    }
    const message = err instanceof Error ? err.message : 'Sync failed';
    currentDump = await updateDump(dumpId, {
      status: 'failed',
      errorMessage: message,
    });
    return {
      dump: currentDump,
      cards: [],
      offlineQueued: false,
      needsApiKey: false,
      error: message,
    };
  } finally {
    inFlightSyncIds.delete(dumpId);
  }
}

export async function createAndSyncDump(input: {
  rawText: string;
  audioClips?: StagedAudioClip[];
  settings: AppSettings;
  onLocalSaved?: () => void;
}): Promise<SyncResult> {
  const now = new Date().toISOString();
  const dumpId = makeId('dump');
  const clips = input.audioClips ?? [];
  const audioClipRecords: AudioClipRecord[] = clips.map((clip, idx) => ({
    id: makeId(`clip-${idx}`),
    dumpId,
    mimeType: clip.mimeType,
    blob: clip.blob,
    durationMs: clip.durationMs,
    createdAt: new Date(Date.now() + idx).toISOString(),
  }));

  const dump: DumpRecord = {
    id: dumpId,
    rawText: input.rawText.trim(),
    audioClipIds: audioClipRecords.map((clip) => clip.id),
    status: 'unsynced',
    isDemo: input.settings.provider === 'demo',
    createdAt: now,
    updatedAt: now,
  };

  await saveDump(dump);
  for (const clip of audioClipRecords) {
    await saveAudioClip(clip);
  }
  input.onLocalSaved?.();

  return runSyncForDump(dumpId, input.settings, 'append');
}

export async function retrySyncDump(dumpId: string, settings: AppSettings): Promise<SyncResult> {
  return runSyncForDump(dumpId, settings, 'append');
}

export async function editAndResyncDump(
  dumpId: string,
  newRawText: string,
  mode: 'append' | 'replace',
  settings: AppSettings,
): Promise<SyncResult> {
  await updateDump(dumpId, { rawText: newRawText.trim(), status: 'unsynced', errorMessage: undefined });
  return runSyncForDump(dumpId, settings, mode);
}

export async function createManualCardFromDump(
  dumpId: string,
  draft: ExtractedIdeaDraft,
): Promise<IdeaCardRecord> {
  const dump = await getDump(dumpId);
  if (!dump) {
    throw new Error(`Dump not found: ${dumpId}`);
  }
  const card = buildIdeaCard(dumpId, dump.rawText, draft, dump.isDemo);
  await saveIdeaCards([card]);
  if (dump.status === 'synced_empty') {
    await updateDump(dumpId, { status: 'synced' });
  }
  return card;
}
