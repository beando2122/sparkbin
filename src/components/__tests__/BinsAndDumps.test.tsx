import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DumpRecord, IdeaCardRecord } from '../../types';
import { AllDumpsView } from '../AllDumpsView';
import { IdeaCard } from '../IdeaCard';

const sampleCard: IdeaCardRecord = {
  id: 'card-1',
  dumpId: 'dump-1',
  category: 'business',
  title: 'Matcha Pop-Up Cart',
  summary: 'Mobile matcha bar for local markets.',
  firstSteps: [
    { id: 's1', text: 'Check permit rules', done: false },
    { id: 's2', text: 'Price minimal cart', done: false },
    { id: 's3', text: 'DM two markets', done: false },
  ],
  originalDumpText: 'Raw ramble about matcha cart',
  isDemo: true,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

const sampleDump: DumpRecord = {
  id: 'dump-1',
  rawText: 'Raw ramble about matcha cart',
  audioClipIds: [],
  status: 'synced',
  isDemo: false,
  createdAt: '2026-12-31T09:59:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

describe('IdeaCard and AllDumpsView', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('IdeaCard toggles step, flips bin, edits title/summary, expands original dump, and copies summary/prompt', async () => {
    const user = userEvent.setup();
    const onToggleStep = vi.fn();
    const onMoveCategory = vi.fn();
    const onUpdateCard = vi.fn();
    const onDeleteCard = vi.fn();
    const onNotify = vi.fn();

    render(
      <IdeaCard
        card={sampleCard}
        onToggleStep={onToggleStep}
        onMoveCategory={onMoveCategory}
        onUpdateCard={onUpdateCard}
        onDeleteCard={onDeleteCard}
        onNotify={onNotify}
      />,
    );

    expect(screen.getByText('Demo')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /check permit rules/i }));
    expect(onToggleStep).toHaveBeenCalledWith('card-1', 's1');

    await user.click(screen.getByRole('button', { name: /move to content/i }));
    expect(onMoveCategory).toHaveBeenCalledWith('card-1', 'content');

    await user.click(screen.getByRole('button', { name: /original dump/i }));
    expect(screen.getByText('Raw ramble about matcha cart')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /edit/i }));
    const titleInput = screen.getByLabelText(/idea title/i);
    await user.clear(titleInput);
    await user.type(titleInput, 'Saturday Matcha Bar');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onUpdateCard).toHaveBeenCalledWith(
      'card-1',
      expect.objectContaining({ title: 'Saturday Matcha Bar' }),
    );

    await user.click(screen.getByRole('button', { name: /copy ai prompt/i }));
    expect(onNotify).toHaveBeenCalledWith('Copied AI prompt');
  });

  it('AllDumpsView shows Synced · No ideas found with Create Card Manually button', async () => {
    const user = userEvent.setup();
    const onCreateManualCard = vi.fn();
    const emptyDump: DumpRecord = {
      ...sampleDump,
      id: 'dump-empty',
      rawText: 'Just a passing note about coffee cups',
      status: 'synced_empty',
    };

    render(
      <AllDumpsView
        dumps={[emptyDump]}
        ideasByDumpId={{}}
        onRetrySync={vi.fn()}
        onEditAndResync={vi.fn()}
        onUpdateUnsyncedDump={vi.fn()}
        onDeleteDump={vi.fn()}
        onCreateManualCard={onCreateManualCard}
        onNotify={vi.fn()}
      />,
    );

    expect(screen.getByText(/synced · no ideas found/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create card manually/i }));
    await user.type(screen.getByLabelText(/manual card title/i), 'Coffee Cup Branding');
    await user.click(screen.getByRole('button', { name: /save card/i }));

    expect(onCreateManualCard).toHaveBeenCalledWith(
      'dump-empty',
      expect.objectContaining({
        category: 'business',
        title: 'Coffee Cup Branding',
      }),
    );
  });

  it('AllDumpsView delete dialog keeps linked cards unchecked by default and passes true when checked', async () => {
    const user = userEvent.setup();
    const onDeleteDump = vi.fn();
    const linked = [sampleCard, { ...sampleCard, id: 'card-2', title: 'Matcha Reel' }];

    render(
      <AllDumpsView
        dumps={[sampleDump]}
        ideasByDumpId={{ 'dump-1': linked }}
        onRetrySync={vi.fn()}
        onEditAndResync={vi.fn()}
        onUpdateUnsyncedDump={vi.fn()}
        onDeleteDump={onDeleteDump}
        onCreateManualCard={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /delete/i }));
    const checkbox = screen.getByRole('checkbox', { name: /also delete 2 linked idea cards/i });
    expect(checkbox).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: /confirm delete/i }));
    expect(onDeleteDump).toHaveBeenLastCalledWith('dump-1', false);

    await user.click(screen.getByRole('button', { name: /delete/i }));
    await user.click(screen.getByRole('checkbox', { name: /also delete 2 linked idea cards/i }));
    await user.click(screen.getByRole('button', { name: /confirm delete/i }));
    expect(onDeleteDump).toHaveBeenLastCalledWith('dump-1', true);
  });

  it('AllDumpsView Edit & Re-Sync dialog offers Add new cards and Replace linked cards', async () => {
    const user = userEvent.setup();
    const onEditAndResync = vi.fn();

    render(
      <AllDumpsView
        dumps={[sampleDump]}
        ideasByDumpId={{ 'dump-1': [sampleCard] }}
        onRetrySync={vi.fn()}
        onEditAndResync={onEditAndResync}
        onUpdateUnsyncedDump={vi.fn()}
        onDeleteDump={vi.fn()}
        onCreateManualCard={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /edit & re-sync/i }));
    const box = screen.getByLabelText(/edit dump text/i);
    await user.clear(box);
    await user.type(box, 'Updated matcha bar idea');
    expect(screen.getByRole('button', { name: /add new cards/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /replace linked cards/i }));

    expect(onEditAndResync).toHaveBeenCalledWith('dump-1', 'Updated matcha bar idea', 'replace');
  });
});
