import type { AudioClipRecord, ExtractedIdeaDraft } from '../types';
import { AIRequestError } from './client';
import { parseExtractedIdeas } from './parser';
import { ORGANIZE_SYSTEM_PROMPT } from './prompts';

export const OPENAI_MODEL = 'gpt-4o-mini';
export const OPENAI_WHISPER_MODEL = 'whisper-1';

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';
const OPENAI_AUDIO_URL = 'https://api.openai.com/v1/audio/transcriptions';

async function readOpenAIError(response: Response): Promise<AIRequestError> {
  let detail = response.statusText || 'Request failed';
  try {
    const errJson = (await response.json()) as { error?: { message?: string } };
    if (errJson.error?.message) detail = errJson.error.message;
  } catch {
    // ignore body parse errors
  }
  return new AIRequestError(`OpenAI error (${response.status}): ${detail}`, response.status);
}

export async function analyzeWithOpenAI(rawText: string, apiKey: string): Promise<ExtractedIdeaDraft[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(OPENAI_CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: ORGANIZE_SYSTEM_PROMPT },
          { role: 'user', content: `Raw brain dump:\n\n${rawText}` },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) throw await readOpenAIError(response);
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    return parseExtractedIdeas(content);
  } catch (err) {
    if (err instanceof AIRequestError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new AIRequestError('OpenAI request timed out. Please try again.');
    }
    throw new AIRequestError(err instanceof Error ? err.message : 'Network error calling OpenAI.');
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeWithOpenAI(clip: AudioClipRecord, apiKey: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const effectiveMime = (clip.mimeType || clip.blob.type || '').toLowerCase();
    const ext = effectiveMime.includes('mp4') ? 'm4a' : 'webm';
    const formData = new FormData();
    formData.append('model', OPENAI_WHISPER_MODEL);
    formData.append('file', clip.blob, `dump-clip.${ext}`);

    const response = await fetch(OPENAI_AUDIO_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
      signal: controller.signal,
    });

    if (!response.ok) throw await readOpenAIError(response);
    const data = (await response.json()) as { text?: string };
    return (data.text ?? '').trim();
  } catch (err) {
    if (err instanceof AIRequestError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new AIRequestError('OpenAI transcription timed out. Please try again.');
    }
    throw new AIRequestError(err instanceof Error ? err.message : 'Network error calling OpenAI Whisper.');
  } finally {
    clearTimeout(timer);
  }
}

export async function testOpenAIConnection(apiKey: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(OPENAI_CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        max_tokens: 4,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw await readOpenAIError(response);
  } catch (err) {
    if (err instanceof AIRequestError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new AIRequestError('OpenAI connection test timed out.');
    }
    throw new AIRequestError(err instanceof Error ? err.message : 'Network error testing OpenAI.');
  } finally {
    clearTimeout(timer);
  }
}
