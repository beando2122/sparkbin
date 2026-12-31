export type BinCategory = 'business' | 'content';

export type DumpStatus = 'unsynced' | 'syncing' | 'synced' | 'synced_empty' | 'failed';

export type AIProviderId = 'gemini' | 'openai' | 'demo';

export interface FirstStep {
  id: string;
  text: string;
  done: boolean;
}

export interface AudioClipRecord {
  id: string;
  dumpId: string;
  mimeType: string;
  blob: Blob;
  durationMs: number;
  createdAt: string;
}

export interface DumpRecord {
  id: string;
  rawText: string;
  audioClipIds: string[];
  status: DumpStatus;
  isDemo: boolean;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface IdeaCardRecord {
  id: string;
  dumpId: string;
  category: BinCategory;
  title: string;
  summary: string;
  firstSteps: [FirstStep, FirstStep, FirstStep];
  originalDumpText: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedIdeaDraft {
  category: BinCategory;
  title: string;
  summary: string;
  firstSteps: [string, string, string];
}

export interface AppSettings {
  provider: AIProviderId;
  geminiApiKey: string;
  openaiApiKey: string;
  safariContinueDismissed: boolean;
}

export interface BackupPayloadV1 {
  version: 1;
  exportedAt: string;
  dumps: DumpRecord[];
  ideas: IdeaCardRecord[];
  preferences: { provider: AIProviderId };
}
