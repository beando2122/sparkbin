import { getActiveApiKey } from '../storage/settings';
import type { AppSettings, AudioClipRecord, ExtractedIdeaDraft } from '../types';
import { analyzeWithDemo, transcribeWithDemo } from './demoProvider';
import { analyzeWithGemini, testGeminiConnection, transcribeWithGemini } from './geminiProvider';
import { analyzeWithOpenAI, testOpenAIConnection, transcribeWithOpenAI } from './openaiProvider';

export class MissingApiKeyError extends Error {
  constructor(provider: AppSettings['provider']) {
    super(`Add your ${provider === 'openai' ? 'OpenAI' : 'Gemini'} API key in Settings before syncing.`);
    this.name = 'MissingApiKeyError';
  }
}

export class AIRequestError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AIRequestError';
    this.status = status;
  }
}

export async function analyzeDump(
  rawText: string,
  settings: AppSettings,
): Promise<ExtractedIdeaDraft[]> {
  if (settings.provider === 'demo') return analyzeWithDemo(rawText);
  const key = getActiveApiKey(settings);
  if (!key) throw new MissingApiKeyError(settings.provider);
  if (settings.provider === 'openai') return analyzeWithOpenAI(rawText, key);
  return analyzeWithGemini(rawText, key);
}

export async function transcribeAudioClip(
  clip: AudioClipRecord,
  settings: AppSettings,
): Promise<string> {
  if (settings.provider === 'demo') return transcribeWithDemo(clip);
  const key = getActiveApiKey(settings);
  if (!key) throw new MissingApiKeyError(settings.provider);
  if (settings.provider === 'openai') return transcribeWithOpenAI(clip, key);
  return transcribeWithGemini(clip, key);
}

export async function testProviderConnection(settings: AppSettings): Promise<void> {
  if (settings.provider === 'demo') return;
  const key = getActiveApiKey(settings);
  if (!key) throw new MissingApiKeyError(settings.provider);
  if (settings.provider === 'openai') return testOpenAIConnection(key);
  return testGeminiConnection(key);
}
