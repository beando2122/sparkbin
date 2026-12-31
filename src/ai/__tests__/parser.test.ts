import { describe, expect, it } from 'vitest';
import { AIParseError, parseExtractedIdeas } from '../parser';

describe('AI output parser', () => {
  it('parses valid multi-idea JSON and empty ideas array', () => {
    const valid = JSON.stringify({
      ideas: [
        {
          category: 'business',
          title: 'Matcha Pop-Up Cart',
          summary: 'Launch a mobile matcha cart at weekend markets.',
          firstSteps: ['Check permits', 'Price equipment', 'Email two markets'],
        },
        {
          category: 'content',
          title: 'Matcha Build Vlog',
          summary: 'Document every week building the cart.',
          firstSteps: ['Pick phone tripod', 'Outline ep 1 hook', 'Film unboxing clip'],
        },
      ],
    });

    const parsed = parseExtractedIdeas(valid);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].category).toBe('business');
    expect(parsed[1].category).toBe('content');
    expect(parseExtractedIdeas('{"ideas": []}')).toEqual([]);
  });

  it('strips markdown code fences and normalizes category case', () => {
    const fenced = '```json\n{"ideas":[{"category":"Business","title":"T","summary":"S","firstSteps":["A","B","C"]}]}\n```';
    const parsed = parseExtractedIdeas(fenced);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].category).toBe('business');
  });

  it('enforces exactly 3 non-empty firstSteps by slicing extras or padding shortfalls', () => {
    const extra = JSON.stringify({
      ideas: [
        {
          category: 'content',
          title: 'Five Step Idea',
          summary: 'Summary',
          firstSteps: ['One', 'Two', 'Three', 'Four', 'Five'],
        },
      ],
    });
    expect(parseExtractedIdeas(extra)[0].firstSteps).toEqual(['One', 'Two', 'Three']);

    const short = JSON.stringify({
      ideas: [
        {
          category: 'business',
          title: 'One Step Idea',
          summary: 'Summary',
          firstSteps: ['Draft one-page offer', '   '],
        },
      ],
    });
    const shortSteps = parseExtractedIdeas(short)[0].firstSteps;
    expect(shortSteps).toHaveLength(3);
    expect(shortSteps[0]).toBe('Draft one-page offer');
    expect(shortSteps[1].trim().length).toBeGreaterThan(0);
    expect(shortSteps[2].trim().length).toBeGreaterThan(0);
  });

  it('drops invalid category entries when other valid ideas remain, and throws AIParseError on unrecoverable text', () => {
    expect(() => parseExtractedIdeas('Sorry, I cannot help with that.')).toThrow(AIParseError);
    expect(() => parseExtractedIdeas('{}')).toThrow(AIParseError);
    expect(() =>
      parseExtractedIdeas(
        JSON.stringify({
          ideas: [{ category: 'errand', title: 'Milk', summary: 'Buy milk', firstSteps: ['Go', 'Pay', 'Home'] }],
        }),
      ),
    ).toThrow(AIParseError);

    const mixed = JSON.stringify({
      ideas: [
        { category: 'errand', title: 'Milk', summary: 'Buy milk', firstSteps: ['Go', 'Pay', 'Home'] },
        { category: 'business', title: 'Candle Kit', summary: 'DIY kit', firstSteps: ['A', 'B', 'C'] },
      ],
    });
    const parsed = parseExtractedIdeas(mixed);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].category).toBe('business');
    expect(parsed[0].title).toBe('Candle Kit');
  });
});
