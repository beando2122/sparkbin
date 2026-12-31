import type { BinCategory, ExtractedIdeaDraft } from '../types';

export class AIParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIParseError';
  }
}

const FALLBACK_STEPS: Record<BinCategory, [string, string, string]> = {
  business: [
    'Write down who this helps and what problem it solves in two sentences.',
    'List the simplest starter version you could test this week.',
    'Message one person or venue to gauge interest before spending money.',
  ],
  content: [
    'Jot down a single punchy opening hook for this piece.',
    'Outline three quick bullet points you want to cover.',
    'Block 15 minutes to capture a rough draft or phone take.',
  ],
};

function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  return trimmed;
}

function normalizeSteps(rawSteps: unknown, category: BinCategory): [string, string, string] {
  const cleaned = Array.isArray(rawSteps)
    ? rawSteps
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => s.length > 0)
    : [];
  const fallbacks = FALLBACK_STEPS[category];
  const result = cleaned.slice(0, 3);
  let fallbackIndex = 0;
  while (result.length < 3) {
    const candidate = fallbacks[fallbackIndex % fallbacks.length];
    if (!result.includes(candidate)) {
      result.push(candidate);
    }
    fallbackIndex += 1;
  }
  return [result[0], result[1], result[2]];
}

export function parseExtractedIdeas(rawText: string): ExtractedIdeaDraft[] {
  const cleaned = stripCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AIParseError('AI response was not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as Record<string, unknown>).ideas)) {
    throw new AIParseError('AI response is missing the ideas array.');
  }

  const rawIdeas = (parsed as { ideas: unknown[] }).ideas;
  if (rawIdeas.length === 0) return [];

  const validIdeas: ExtractedIdeaDraft[] = [];
  for (const item of rawIdeas) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawCategory = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : '';
    if (rawCategory !== 'business' && rawCategory !== 'content') continue;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
    if (!title && !summary) continue;
    validIdeas.push({
      category: rawCategory,
      title: title || (rawCategory === 'business' ? 'Untitled Business Idea' : 'Untitled Content Idea'),
      summary: summary || title,
      firstSteps: normalizeSteps(obj.firstSteps, rawCategory),
    });
  }

  if (validIdeas.length === 0) {
    throw new AIParseError('AI returned ideas, but none matched Business or Content.');
  }

  return validIdeas;
}
