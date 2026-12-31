import type { AudioClipRecord, BinCategory, ExtractedIdeaDraft } from '../types';

const BUSINESS_KEYWORDS = [
  'sell',
  'client',
  'price',
  'shop',
  'pop-up',
  'popup',
  'offer',
  'service',
  'product',
  'business',
  'launch',
  'store',
  'cart',
  'course',
  'market',
  'kit',
];

const CONTENT_KEYWORDS = [
  'video',
  'post',
  'tiktok',
  'reel',
  'youtube',
  'podcast',
  'newsletter',
  'content',
  'thread',
  'series',
  'blog',
  'script',
  'story',
  'film',
  'filming',
];

function classifySentence(sentence: string): BinCategory | null {
  const lower = sentence.toLowerCase();
  const businessHits = BUSINESS_KEYWORDS.filter((kw) => lower.includes(kw)).length;
  const contentHits = CONTENT_KEYWORDS.filter((kw) => lower.includes(kw)).length;
  if (businessHits === 0 && contentHits === 0) return null;
  return contentHits > businessHits ? 'content' : 'business';
}

function makeTitle(sentence: string, category: BinCategory): string {
  const words = sentence
    .replace(/^(also\s+|and\s+|i\s+want\s+to\s+|i\s+should\s+|maybe\s+|we\s+could\s+)/i, '')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  if (words.length === 0) return category === 'business' ? 'New Business Idea' : 'New Content Idea';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function makeSteps(category: BinCategory): [string, string, string] {
  if (category === 'business') {
    return [
      'Write down the core offer and rough starter price in one note.',
      'List the bare-minimum supplies or tools needed for a tiny first test.',
      'Reach out to two potential customers, friends, or local spots this week.',
    ];
  }
  return [
    'Write a punchy 1-sentence hook that makes someone stop scrolling.',
    'Outline three quick talking points or shots in bullet form.',
    'Record a rough first take on your phone without worrying about editing.',
  ];
}

export async function analyzeWithDemo(rawText: string): Promise<ExtractedIdeaDraft[]> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const sentences = trimmed
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const grouped: Record<BinCategory, string[]> = { business: [], content: [] };
  for (const sentence of sentences) {
    const category = classifySentence(sentence);
    if (category) grouped[category].push(sentence);
  }

  const drafts: ExtractedIdeaDraft[] = [];
  for (const category of ['business', 'content'] as BinCategory[]) {
    const items = grouped[category];
    if (items.length === 0) continue;
    const joined = items.join(' ');
    drafts.push({
      category,
      title: makeTitle(items[0], category),
      summary: `${joined} (Generated locally in Demo Mode so you can preview the full SparkBin workflow.)`,
      firstSteps: makeSteps(category),
    });
  }
  return drafts;
}

export async function transcribeWithDemo(clip: AudioClipRecord): Promise<string> {
  const seconds = Math.max(1, Math.round(clip.durationMs / 1000));
  return `[Demo voice clip transcript (${seconds}s): Launch a starter pop-up offer and film a short behind-the-scenes reel.]`;
}
