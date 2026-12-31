import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { resetDbForTests } from '../storage/db';
import { loadSettings } from '../storage/settings';

describe('SparkBin end-to-end app flow', () => {
  const origUA = navigator.userAgent;

  beforeEach(async () => {
    localStorage.clear();
    await resetDbForTests();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUA });
    vi.restoreAllMocks();
  });

  it('captures a mixed ramble in Demo Mode, syncs into Business and Content tabs with badge counts, and clears demo items from Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    const box = screen.getByLabelText(/brain dump input/i);
    await user.type(
      box,
      'I want to launch a weekend matcha pop-up cart to sell drinks. Also I should film a TikTok reel series showing the setup.',
    );
    await user.click(screen.getByRole('button', { name: /^sync$/i }));

    // Friendly setup modal appears when no API key is saved
    expect(await screen.findByRole('dialog', { name: /finish one-time setup/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try demo mode/i }));

    // Wait for Business (1) and Content (1) tab badges to update
    const businessTab = await screen.findByRole('button', { name: /business/i });
    const contentTab = screen.getByRole('button', { name: /content/i });
    await waitFor(() => {
      expect(within(businessTab).getByText('1')).toBeInTheDocument();
      expect(within(contentTab).getByText('1')).toBeInTheDocument();
    });

    await user.click(businessTab);
    expect(await screen.findByRole('heading', { name: /business ideas/i })).toBeInTheDocument();
    expect(screen.getByText('Demo')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /all dumps/i }));
    expect(await screen.findByText(/weekend matcha pop-up cart/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /settings/i }));
    const clearBtn = await screen.findByRole('button', { name: /clear demo items/i });
    await user.click(clearBtn);
    await user.click(screen.getByRole('button', { name: /close settings/i }));

    await waitFor(() => {
      expect(within(businessTab).queryByText('1')).not.toBeInTheDocument();
      expect(within(contentTab).queryByText('1')).not.toBeInTheDocument();
    });
  });

  it('shows Add to Home Screen First guard in regular iOS Safari before API key entry, with Demo Mode and Continue options', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    });

    render(<App />);
    const guard = await screen.findByRole('region', { name: /add to home screen first/i });
    expect(within(guard).getByText('Share')).toBeInTheDocument();
    expect(within(guard).getByText('Add to Home Screen')).toBeInTheDocument();
    expect(within(guard).getByRole('button', { name: /continue in browser anyway/i })).toBeInTheDocument();

    await user.click(within(guard).getByRole('button', { name: /preview in demo mode/i }));
    expect(loadSettings().provider).toBe('demo');
  });

  it('renders Settings privacy note explaining unpaid Gemini tier vs paid billing or OpenAI', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /settings/i }));
    const dialog = await screen.findByRole('dialog', { name: /settings/i });
    expect(
      within(dialog).getByRole('option', { name: 'Google Gemini (gemini-3.5-flash-lite)' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/unpaid free tier/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/paid billing/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/openai api/i)).toBeInTheDocument();
  });

  it('keeps all editable text inputs at >= 16px in app.css', async () => {
    const fsMod = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsMod)) as {
      readFileSync: (path: string, enc: string) => string;
    };
    const css = readFileSync('src/styles/app.css', 'utf8');
    expect(css).toMatch(/input,\s*textarea,\s*select\s*\{[^}]*font-size:\s*16px/i);
  });
});
