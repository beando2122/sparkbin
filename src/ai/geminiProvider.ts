import type { AudioClipRecord, ExtractedIdeaDraft } from '../types';
import { AIRequestError } from './client';
import { parseExtractedIdeas } from './parser';
import { AUDIO_TRANSCRIBE_PROMPT, GEMINI_RESPONSE_SCHEMA, ORGANIZE_SYSTEM_PROMPT } from './prompts';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_BASE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

function extractGeminiText(data: unknown): string {
  const obj = data as {
    promptFeedback?: { blockReason?: string };
    candidates?: Array<{
      finishReason?: string;
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  if (obj.promptFeedback?.blockReason) {
    throw new AIRequestError(`Gemini blocked this request (${obj.promptFeedback.blockReason}).`);
  }
  const firstCandidate = obj.candidates?.[0];
  if (!firstCandidate) {
    throw new AIRequestError('Gemini returned no candidates — your original dump/audio was kept safe.');
  }
  const parts = firstCandidate.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('').trim();
  const reason = firstCandidate.finishReason;
  if (
    !text &&
    reason &&
    reason !== 'STOP'
  ) {
    throw new AIRequestError(`Gemini stopped without output (${reason}).`);
  }
  return text;
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    try {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIndex = result.indexOf(',');
          resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
        };
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio clip.'));
        reader.readAsDataURL(blob);
      });
    } catch {
      // fall through to arrayBuffer encoding
    }
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function callGemini(apiKey: string, payload: unknown, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(GEMINI_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = response.statusText || 'Request failed';
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        if (errJson.error?.message) detail = errJson.error.message;
      } catch {
        // ignore JSON parse errors on error body
      }
      throw new AIRequestError(`Gemini error (${response.status}): ${detail}`, response.status);
    }

    const data = await response.json();
    return extractGeminiText(data);
  } catch (err) {
    if (err instanceof AIRequestError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new AIRequestError('Gemini request timed out. Please try again.');
    }
    throw new AIRequestError(err instanceof Error ? err.message : 'Network error calling Gemini.');
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeWithGemini(rawText: string, apiKey: string): Promise<ExtractedIdeaDraft[]> {
  const text = await callGemini(
    apiKey,
    {
      systemInstruction: {
        parts: [{ text: ORGANIZE_SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: `Raw brain dump:\n\n${rawText}` }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: GEMINI_RESPONSE_SCHEMA,
        temperature: 0.4,
      },
    },
    45_000,
  );
  return parseExtractedIdeas(text);
}

export async function transcribeWithGemini(clip: AudioClipRecord, apiKey: string): Promise<string> {
  const base64Data = await blobToBase64(clip.blob);
  const rawMime = clip.mimeType || clip.blob.type || 'audio/mp4';
  const mimeType = rawMime.split(';')[0].trim() || 'audio/mp4';
  return callGemini(
    apiKey,
    {
      contents: [
        {
          role: 'user',
          parts: [
            { text: AUDIO_TRANSCRIBE_PROMPT },
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
      },
    },
    90_000,
  );
}

export async function testGeminiConnection(apiKey: string): Promise<void> {
  await callGemini(
    apiKey,
    {
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
      generationConfig: { maxOutputTokens: 4 },
    },
    15_000,
  );
}
