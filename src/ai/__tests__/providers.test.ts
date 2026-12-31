import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioClipRecord } from '../../types';
import { AIRequestError, analyzeDump, MissingApiKeyError } from '../client';
import { analyzeWithDemo } from '../demoProvider';
import { analyzeWithGemini, GEMINI_MODEL, transcribeWithGemini } from '../geminiProvider';
import { analyzeWithOpenAI, OPENAI_MODEL, OPENAI_WHISPER_MODEL, transcribeWithOpenAI } from '../openaiProvider';

const sampleClip: AudioClipRecord = {
  id: 'clip-1',
  dumpId: 'dump-1',
  mimeType: 'audio/mp4',
  blob: new Blob(['fake-audio-bytes'], { type: 'audio/mp4' }),
  durationMs: 3200,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('AI providers and client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('demo provider splits business and content sentences and returns empty array for errands', async () => {
    const mixed = await analyzeWithDemo(
      'I want to launch a weekend matcha pop-up cart to sell drinks. Also I should film a TikTok reel series showing the setup.',
    );
    expect(mixed.map((item) => item.category).sort()).toEqual(['business', 'content']);
    expect(mixed[0].firstSteps).toHaveLength(3);

    const errand = await analyzeWithDemo('buy milk and eggs before 6pm');
    expect(errand).toEqual([]);
  });

  it('gemini provider calls generativelanguage endpoint with structured JSON config and returns parsed ideas', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      ideas: [
                        {
                          category: 'business',
                          title: 'Weekend Candle Kit',
                          summary: 'Sell starter kits online.',
                          firstSteps: ['List scents', 'Order jars', 'Set price'],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const ideas = await analyzeWithGemini('Sell candle kits', 'gem-secret');
    expect(ideas).toHaveLength(1);
    expect(ideas[0].title).toBe('Weekend Candle Kit');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(String(url)).toContain('gemini-3.5-flash-lite:generateContent');
    expect(String(url)).not.toContain('gem-secret');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-secret');
    const body = JSON.parse(String(init?.body));
    expect(body.generationConfig.responseMimeType).toBe('application/json');

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Transcript from Gemini audio' }] } }],
        }),
        { status: 200 },
      ),
    );

    const transcript = await transcribeWithGemini(sampleClip, 'gem-secret');
    expect(transcript).toBe('Transcript from Gemini audio');
    const audioBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(audioBody.contents[0].parts[1].inlineData.mimeType).toBe('audio/mp4');
    expect(audioBody.contents[0].parts[1].inlineData.data.length).toBeGreaterThan(0);
  });

  it('openai provider calls chat/completions and whisper-1 FormData endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ideas: [
                    {
                      category: 'content',
                      title: 'Morning Podcast Clip',
                      summary: 'Share daily lessons.',
                      firstSteps: ['Pick mic', 'Write hook', 'Record 60s'],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const ideas = await analyzeWithOpenAI('Start a morning podcast clip series', 'sk-test');
    expect(ideas).toHaveLength(1);
    const [chatUrl, chatInit] = fetchSpy.mock.calls[0];
    expect(String(chatUrl)).toContain('/v1/chat/completions');
    expect((chatInit?.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(String(chatInit?.body)).model).toBe(OPENAI_MODEL);

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'Whisper transcript text' }), { status: 200 }),
    );
    const transcript = await transcribeWithOpenAI(sampleClip, 'sk-test');
    expect(transcript).toBe('Whisper transcript text');
    const [audioUrl, audioInit] = fetchSpy.mock.calls[1];
    expect(String(audioUrl)).toContain('/v1/audio/transcriptions');
    expect(audioInit?.body).toBeInstanceOf(FormData);
    expect((audioInit?.body as FormData).get('model')).toBe(OPENAI_WHISPER_MODEL);
  });

  it('client throws MissingApiKeyError when real provider has empty key and surfaces readable HTTP 401 message', async () => {
    await expect(
      analyzeDump('idea', {
        provider: 'gemini',
        geminiApiKey: '',
        openaiApiKey: '',
        safariContinueDismissed: false,
      }),
    ).rejects.toThrow(MissingApiKeyError);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 401 }),
    );

    await expect(
      analyzeDump('idea', {
        provider: 'gemini',
        geminiApiKey: 'bad-key',
        openaiApiKey: '',
        safariContinueDismissed: false,
      }),
    ).rejects.toThrow(AIRequestError);
  });
});
