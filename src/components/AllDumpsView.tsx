import { useState } from 'react';
import { Copy, Mic, PlusCircle, RefreshCw, Trash2 } from 'lucide-react';
import { copyTextToClipboard } from '../copy/clipboard';
import type { BinCategory, DumpRecord, ExtractedIdeaDraft, IdeaCardRecord } from '../types';

export interface AllDumpsViewProps {
  dumps: DumpRecord[];
  ideasByDumpId: Record<string, IdeaCardRecord[]>;
  isSyncing?: boolean;
  hasRealKey?: boolean;
  onRetrySync: (dumpId: string) => void;
  onResyncWithRealAi?: (dumpId: string) => void;
  onEditAndResync: (dumpId: string, newRawText: string, mode: 'append' | 'replace') => void;
  onUpdateUnsyncedDump: (dumpId: string, newRawText: string) => void;
  onDeleteDump: (dumpId: string, deleteLinkedCards: boolean) => void;
  onCreateManualCard: (dumpId: string, draft: ExtractedIdeaDraft) => void;
  onNotify: (message: string) => void;
}

const STATUS_LABELS: Record<DumpRecord['status'], string> = {
  unsynced: 'Unsynced',
  syncing: 'Syncing…',
  synced: 'Synced',
  synced_empty: 'Synced · No ideas found',
  failed: 'Sync Failed',
};

export function AllDumpsView({
  dumps,
  ideasByDumpId,
  isSyncing = false,
  hasRealKey = false,
  onRetrySync,
  onResyncWithRealAi,
  onEditAndResync,
  onUpdateUnsyncedDump,
  onDeleteDump,
  onCreateManualCard,
  onNotify,
}: AllDumpsViewProps) {
  const [editingDump, setEditingDump] = useState<DumpRecord | null>(null);
  const [editText, setEditText] = useState('');
  const [deletingDump, setDeletingDump] = useState<DumpRecord | null>(null);
  const [deleteLinkedChecked, setDeleteLinkedChecked] = useState(false);
  const [manualDump, setManualDump] = useState<DumpRecord | null>(null);
  const [manualCategory, setManualCategory] = useState<BinCategory>('business');
  const [manualTitle, setManualTitle] = useState('');
  const [manualSummary, setManualSummary] = useState('');

  const openEdit = (dump: DumpRecord) => {
    setEditingDump(dump);
    setEditText(dump.rawText);
  };

  const openDelete = (dump: DumpRecord) => {
    setDeletingDump(dump);
    setDeleteLinkedChecked(false);
  };

  const openManual = (dump: DumpRecord) => {
    setManualDump(dump);
    setManualCategory('business');
    setManualTitle('');
    setManualSummary(dump.rawText);
  };

  const handleCopyRaw = async (text: string) => {
    const ok = await copyTextToClipboard(text);
    onNotify(ok ? 'Copied raw dump' : 'Could not copy automatically.');
  };

  const linkedCountForDelete = deletingDump ? (ideasByDumpId[deletingDump.id]?.length ?? 0) : 0;

  return (
    <section className="view-section" aria-label="All Dumps">
      <header className="view-header">
        <h2>All Dumps</h2>
        <p className="view-subtitle">Every raw voice or text dump stays safe right here on your iPhone.</p>
      </header>

      {dumps.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state__title">No dumps yet</p>
          <p className="empty-state__body">
            Your full chronological log will appear here as soon as you capture your first thought.
          </p>
        </div>
      ) : (
        <div className="card-stack">
          {dumps.map((dump) => {
            const linkedCards = ideasByDumpId[dump.id] ?? [];
            const isUnsyncedOrFailed = dump.status === 'unsynced' || dump.status === 'failed';
            const dateStr = new Date(dump.createdAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            });

            return (
              <article key={dump.id} className="dump-card">
                <div className="dump-card__header">
                  <div className="idea-card__badges">
                    <span className={`pill pill--status-${dump.status}`}>{STATUS_LABELS[dump.status]}</span>
                    {dump.isDemo && <span className="pill pill--demo">Demo</span>}
                    {dump.audioClipIds.length > 0 && (
                      <span className="pill pill--audio">
                        <Mic size={12} /> {dump.audioClipIds.length} clip
                        {dump.audioClipIds.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <span className="idea-card__date">{dateStr}</span>
                </div>

                <p className="dump-card__text">
                  {dump.rawText || '(Voice clip waiting to transcribe when synced)'}
                </p>

                {dump.errorMessage && <p className="inline-error">{dump.errorMessage}</p>}

                {linkedCards.length > 0 && (
                  <p className="dump-card__linked">
                    Created {linkedCards.length} card{linkedCards.length === 1 ? '' : 's'}:{' '}
                    {linkedCards.map((c) => c.title).join(', ')}
                  </p>
                )}

                <div className="dump-card__actions">
                  {isUnsyncedOrFailed && (
                    <button
                      type="button"
                      className="btn btn--primary btn--compact"
                      disabled={isSyncing}
                      onClick={() => onRetrySync(dump.id)}
                    >
                      <RefreshCw size={14} />
                      <span>{dump.status === 'failed' ? 'Retry Sync' : 'Sync'}</span>
                    </button>
                  )}

                  {dump.isDemo && !isUnsyncedOrFailed && hasRealKey && onResyncWithRealAi && (
                    <button
                      type="button"
                      className="btn btn--primary btn--compact"
                      disabled={isSyncing}
                      onClick={() => onResyncWithRealAi(dump.id)}
                    >
                      <RefreshCw size={14} />
                      <span>Re-sync with Real AI</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn--secondary btn--compact"
                    disabled={isSyncing}
                    onClick={() => openEdit(dump)}
                  >
                    <span>{isUnsyncedOrFailed ? 'Edit' : 'Edit & Re-Sync'}</span>
                  </button>

                  {dump.status === 'synced_empty' && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--compact"
                      onClick={() => openManual(dump)}
                    >
                      <PlusCircle size={14} />
                      <span>Create Card Manually</span>
                    </button>
                  )}

                  {dump.rawText && (
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => void handleCopyRaw(dump.rawText)}
                    >
                      <Copy size={14} />
                      <span>Copy Raw Dump</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="text-btn text-btn--danger"
                    onClick={() => openDelete(dump)}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editingDump && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit dump">
          <div className="modal-card">
            <h3>
              {editingDump.status === 'unsynced' || editingDump.status === 'failed'
                ? 'Edit Draft'
                : 'Edit & Re-Sync'}
            </h3>
            <label className="field-label">
              Edit dump text
              <textarea
                rows={5}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
              />
            </label>
            {editingDump.status === 'unsynced' || editingDump.status === 'failed' ? (
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    onUpdateUnsyncedDump(editingDump.id, editText);
                    setEditingDump(null);
                  }}
                >
                  Save Draft
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setEditingDump(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <p className="helper-text">
                  Adding new cards keeps your existing cards and checked steps safe. Replacing deletes the
                  old linked cards for this dump.
                </p>
                <div className="button-stack">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => {
                      onEditAndResync(editingDump.id, editText, 'append');
                      setEditingDump(null);
                    }}
                  >
                    Add new cards
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger-outline"
                    onClick={() => {
                      onEditAndResync(editingDump.id, editText, 'replace');
                      setEditingDump(null);
                    }}
                  >
                    Replace linked cards
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={() => setEditingDump(null)}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {deletingDump && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Delete dump">
          <div className="modal-card">
            <h3>Delete raw dump?</h3>
            <p className="helper-text">
              Any Business or Content cards created from this dump keep a snapshot of your original words.
            </p>
            {linkedCountForDelete > 0 && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={deleteLinkedChecked}
                  onChange={(e) => setDeleteLinkedChecked(e.target.checked)}
                />
                <span>
                  Also delete {linkedCountForDelete} linked idea card
                  {linkedCountForDelete === 1 ? '' : 's'}
                </span>
              </label>
            )}
            <div className="button-row">
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => {
                  onDeleteDump(deletingDump.id, deleteLinkedChecked);
                  setDeletingDump(null);
                }}
              >
                Confirm Delete
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setDeletingDump(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {manualDump && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create card manually">
          <form
            className="modal-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualTitle.trim()) return;
              onCreateManualCard(manualDump.id, {
                category: manualCategory,
                title: manualTitle.trim(),
                summary: manualSummary.trim() || manualTitle.trim(),
                firstSteps:
                  manualCategory === 'business'
                    ? [
                        'Write who this helps in one sentence.',
                        'Sketch the simplest first version to test.',
                        'Share it with one person for quick feedback.',
                      ]
                    : [
                        'Write a punchy one-line hook.',
                        'List three short bullet points to cover.',
                        'Capture a rough first draft on your phone.',
                      ],
              });
              setManualDump(null);
            }}
          >
            <h3>Create Card Manually</h3>
            <label className="field-label">
              Bin
              <select
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as BinCategory)}
              >
                <option value="business">Business</option>
                <option value="content">Content</option>
              </select>
            </label>
            <label className="field-label">
              Manual card title
              <input
                type="text"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                required
              />
            </label>
            <label className="field-label">
              Summary
              <textarea
                rows={3}
                value={manualSummary}
                onChange={(e) => setManualSummary(e.target.value)}
              />
            </label>
            <div className="button-row">
              <button type="submit" className="btn btn--primary">
                Save Card
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setManualDump(null)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
