import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IdeaCardRecord } from '../../types';
import { copyTextToClipboard } from '../clipboard';
import { formatAiPromptCopy, formatSummaryCopy } from '../formatters';

const sampleCard: IdeaCardRecord = {
  id: 'card-1',
  dumpId: 'dump-1',
  category: 'business',
  title: 'Weekend Matcha Pop-Up Cart',
  summary: 'Mobile matcha bar for local farmers markets.',
  firstSteps: [
    { id: 's1', text: 'Check local mobile beverage permit', done: false },
    { id: 's2', text: 'Price a minimal starter cart setup', done: true },
    { id: 's3', text: 'Message 2 weekend markets about spots', done: false },
  ],
  originalDumpText: 'What if I set up a cute matcha cart at the Saturday market?',
  isDemo: false,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

describe('copy formatters and clipboard helper', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formatSummaryCopy and formatAiPromptCopy include bin label, 3 steps, and under-30-minute coaching instructions', () => {
    const summary = formatSummaryCopy(sampleCard);
    expect(summary).toContain('[Business]');
    expect(summary).toContain('Weekend Matcha Pop-Up Cart');
    expect(summary).toContain('1. Check local mobile beverage permit');
    expect(summary).toContain('2. Price a minimal starter cart setup');
    expect(summary).toContain('3. Message 2 weekend markets about spots');

    const prompt = formatAiPromptCopy(sampleCard);
    expect(prompt).toContain(sampleCard.originalDumpText);
    expect(prompt).toContain('under 30 minutes');
    expect(prompt).toContain('at most 2 clarifying questions');
    expect(prompt).toContain('1. Check local mobile beverage permit');
    expect(prompt).toContain('2. Price a minimal starter cart setup');
    expect(prompt).toContain('3. Message 2 weekend markets about spots');
  });

  it('copyTextToClipboard falls back to read-only 16px textarea + execCommand when clipboard.writeText rejects', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')),
      },
    });

    let capturedTextarea: HTMLTextAreaElement | null = null;
    const origAppend = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLTextAreaElement) capturedTextarea = node;
      return origAppend(node);
    });

    const execMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execMock,
    });

    const ok = await copyTextToClipboard('Hello from SparkBin');
    expect(ok).toBe(true);
    expect(execMock).toHaveBeenCalledWith('copy');
    expect(capturedTextarea).not.toBeNull();
    expect(capturedTextarea!.readOnly).toBe(true);
    expect(capturedTextarea!.style.fontSize).toBe('16px');
    expect(document.body.contains(capturedTextarea!)).toBe(false);
  });
});
