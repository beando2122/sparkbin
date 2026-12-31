import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, Inbox, Mic, Settings, Sparkles } from 'lucide-react';
import { AllDumpsView } from './components/AllDumpsView';
import { BinView } from './components/BinView';
import { DumpView } from './components/DumpView';
import { SafariInstallGuard } from './components/SafariInstallGuard';
import { SettingsSheet } from './components/SettingsSheet';
import {
  clearDemoData,
  deleteDump,
  deleteIdeaCard,
  listAllIdeas,
  listDumps,
  moveIdeaCategory,
  saveIdeaCards,
  toggleIdeaStep,
  updateDump,
  updateIdeaCard,
} from './storage/db';
import { getActiveApiKey, isIosSafariBrowser, loadSettings, saveSettings } from './storage/settings';
import {
  createAndSyncDump,
  createManualCardFromDump,
  editAndResyncDump,
  retrySyncDump,
  type StagedAudioClip,
} from './sync/syncDump';
import type {
  AIProviderId,
  AppSettings,
  BinCategory,
  DumpRecord,
  ExtractedIdeaDraft,
  IdeaCardRecord,
} from './types';

type TabId = 'dump' | 'business' | 'content' | 'all';

interface ToastState {
  message: string;
  undoCard?: IdeaCardRecord;
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dump');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [dumps, setDumps] = useState<DumpRecord[]>([]);
  const [ideas, setIdeas] = useState<IdeaCardRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showNoKeyModal, setShowNoKeyModal] = useState(false);
  const [pendingKeyDumpId, setPendingKeyDumpId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string, undoCard?: IdeaCardRecord) => {
    setToast({ message, undoCard });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), undoCard ? 5000 : 2600);
  }, []);

  const refreshData = useCallback(async () => {
    const [nextDumps, nextIdeas] = await Promise.all([listDumps(), listAllIdeas()]);
    setDumps(nextDumps);
    setIdeas(nextIdeas);
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const existingDumps = await listDumps();
        for (const dump of existingDumps) {
          if (dump.status === 'syncing') {
            await updateDump(dump.id, {
              status: 'failed',
              errorMessage: 'Sync was interrupted — tap Retry.',
            });
          }
        }
        await refreshData();
      } catch {
        notify('Could not load saved ideas from device storage.');
      }
    };
    void init();
    void navigator.storage?.persist?.();
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [notify, refreshData]);

  const updateAppSettings = useCallback((next: AppSettings) => {
    saveSettings(next);
    setSettings(next);
  }, []);

  const businessCards = useMemo(() => ideas.filter((i) => i.category === 'business'), [ideas]);
  const contentCards = useMemo(() => ideas.filter((i) => i.category === 'content'), [ideas]);
  const demoItemCount = useMemo(
    () => dumps.filter((d) => d.isDemo).length + ideas.filter((i) => i.isDemo).length,
    [dumps, ideas],
  );
  const ideasByDumpId = useMemo(() => {
    const map: Record<string, IdeaCardRecord[]> = {};
    for (const idea of ideas) {
      if (!map[idea.dumpId]) map[idea.dumpId] = [];
      map[idea.dumpId].push(idea);
    }
    return map;
  }, [ideas]);

  const hasRealKey = settings.provider !== 'demo' && Boolean(getActiveApiKey(settings));
  const showSafariGuard = isIosSafariBrowser() && !settings.safariContinueDismissed;

  const providerLabel =
    settings.provider === 'demo'
      ? 'Demo Mode'
      : settings.provider === 'openai'
        ? 'OpenAI'
        : 'Gemini';

  const handleSyncResult = useCallback(
    async (result: Awaited<ReturnType<typeof createAndSyncDump>>) => {
      await refreshData();
      if (result.offlineQueued) {
        notify('Saved offline in All Dumps — tap Sync when back online');
        return;
      }
      if (result.needsApiKey) {
        setPendingKeyDumpId(result.dump.id);
        setShowNoKeyModal(true);
        return;
      }
      if (result.error) {
        notify(`Saved safely, sync failed: ${result.error}`);
        return;
      }
      if (result.cards.length === 0) {
        notify('Saved in All Dumps · No ideas found');
      } else {
        notify(`Organized ${result.cards.length} idea${result.cards.length === 1 ? '' : 's'}!`);
      }
    },
    [notify, refreshData],
  );

  const handleCreateAndSync = async (input: {
    rawText: string;
    audioClips: StagedAudioClip[];
    onLocalSaved: () => void;
  }) => {
    setIsSyncing(true);
    try {
      const result = await createAndSyncDump({
        rawText: input.rawText,
        audioClips: input.audioClips,
        settings,
        onLocalSaved: input.onLocalSaved,
      });
      await handleSyncResult(result);
    } catch (err) {
      notify(
        `Could not save dump locally: ${err instanceof Error ? err.message : 'storage error'}`,
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRetrySync = async (dumpId: string) => {
    setIsSyncing(true);
    try {
      const result = await retrySyncDump(dumpId, settings);
      await handleSyncResult(result);
    } catch (err) {
      notify(`Sync failed: ${err instanceof Error ? err.message : 'storage error'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleResyncWithRealAi = async (dumpId: string) => {
    const dump = dumps.find((d) => d.id === dumpId);
    if (!dump) return;
    setIsSyncing(true);
    try {
      const result = await editAndResyncDump(dumpId, dump.rawText, 'replace', settings);
      await handleSyncResult(result);
    } catch (err) {
      notify(`Re-sync failed: ${err instanceof Error ? err.message : 'storage error'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleTryDemoFromModal = async () => {
    const demoSettings: AppSettings = { ...settings, provider: 'demo' };
    updateAppSettings(demoSettings);
    setShowNoKeyModal(false);
    if (pendingKeyDumpId) {
      const dumpId = pendingKeyDumpId;
      setPendingKeyDumpId(null);
      setIsSyncing(true);
      try {
        const result = await retrySyncDump(dumpId, demoSettings);
        await handleSyncResult(result);
      } catch (err) {
        notify(`Demo sync failed: ${err instanceof Error ? err.message : 'storage error'}`);
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const handleToggleStep = async (cardId: string, stepId: string) => {
    try {
      await toggleIdeaStep(cardId, stepId);
      await refreshData();
    } catch {
      notify('Could not update step.');
    }
  };

  const handleMoveCategory = async (cardId: string, target: BinCategory) => {
    try {
      await moveIdeaCategory(cardId, target);
      await refreshData();
      notify(`Moved to ${target === 'business' ? 'Business' : 'Content'}`);
    } catch {
      notify('Could not move card.');
    }
  };

  const handleUpdateCard = async (
    cardId: string,
    patch: { title: string; summary: string; firstSteps: IdeaCardRecord['firstSteps'] },
  ) => {
    try {
      await updateIdeaCard(cardId, patch);
      await refreshData();
      notify('Card updated');
    } catch {
      notify('Could not save card edits.');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    try {
      const card = ideas.find((i) => i.id === cardId);
      await deleteIdeaCard(cardId);
      await refreshData();
      if (card) notify('Card deleted', card);
    } catch {
      notify('Could not delete card.');
    }
  };

  const handleUndoDelete = async () => {
    if (!toast?.undoCard) return;
    try {
      await saveIdeaCards([toast.undoCard]);
      setToast(null);
      await refreshData();
    } catch {
      notify('Could not restore card.');
    }
  };

  const handleClearDemo = async () => {
    try {
      const res = await clearDemoData();
      await refreshData();
      notify(
        `Cleared ${res.deletedDumps} demo dump${res.deletedDumps === 1 ? '' : 's'} & ${res.deletedIdeas} card${res.deletedIdeas === 1 ? '' : 's'}`,
      );
    } catch {
      notify('Could not clear demo items.');
    }
  };

  const handleBackupImported = async (
    importedProvider: AIProviderId | undefined,
    mode: 'merge' | 'replace',
  ) => {
    if (
      importedProvider &&
      importedProvider !== settings.provider &&
      (mode === 'replace' || !hasRealKey)
    ) {
      updateAppSettings({ ...settings, provider: importedProvider });
    }
    await refreshData();
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <span className="app-brand__dot" aria-hidden="true" />
          <h1>SparkBin</h1>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Settings"
          onClick={() => setShowSettings(true)}
        >
          <Settings size={21} />
        </button>
      </header>

      <main className="app-main">
        {showSafariGuard && (
          <SafariInstallGuard
            onPreviewDemo={() => {
              updateAppSettings({ ...settings, provider: 'demo', safariContinueDismissed: true });
              notify('Previewing in Demo Mode');
            }}
            onContinueAnyway={() => {
              updateAppSettings({ ...settings, safariContinueDismissed: true });
            }}
          />
        )}

        <DumpView
          hidden={activeTab !== 'dump'}
          isSyncing={isSyncing}
          providerLabel={providerLabel}
          onSyncDump={handleCreateAndSync}
        />

        {activeTab === 'business' && (
          <BinView
            category="business"
            cards={businessCards}
            onToggleStep={(c, s) => void handleToggleStep(c, s)}
            onMoveCategory={(c, t) => void handleMoveCategory(c, t)}
            onUpdateCard={(c, p) => void handleUpdateCard(c, p)}
            onDeleteCard={(c) => void handleDeleteCard(c)}
            onNotify={notify}
          />
        )}

        {activeTab === 'content' && (
          <BinView
            category="content"
            cards={contentCards}
            onToggleStep={(c, s) => void handleToggleStep(c, s)}
            onMoveCategory={(c, t) => void handleMoveCategory(c, t)}
            onUpdateCard={(c, p) => void handleUpdateCard(c, p)}
            onDeleteCard={(c) => void handleDeleteCard(c)}
            onNotify={notify}
          />
        )}

        {activeTab === 'all' && (
          <AllDumpsView
            dumps={dumps}
            ideasByDumpId={ideasByDumpId}
            isSyncing={isSyncing}
            hasRealKey={hasRealKey}
            onRetrySync={(id) => void handleRetrySync(id)}
            onResyncWithRealAi={(id) => void handleResyncWithRealAi(id)}
            onEditAndResync={(id, text, mode) => {
              setIsSyncing(true);
              void editAndResyncDump(id, text, mode, settings)
                .then(handleSyncResult)
                .catch((err) =>
                  notify(`Re-sync failed: ${err instanceof Error ? err.message : 'storage error'}`),
                )
                .finally(() => setIsSyncing(false));
            }}
            onUpdateUnsyncedDump={(id, text) => {
              void updateDump(id, { rawText: text.trim() })
                .then(async () => {
                  await refreshData();
                  notify('Draft updated');
                })
                .catch(() => notify('Could not save draft.'));
            }}
            onDeleteDump={(id, deleteLinkedCards) => {
              void deleteDump(id, { deleteLinkedCards })
                .then(async () => {
                  await refreshData();
                  notify('Dump deleted');
                })
                .catch(() => notify('Could not delete dump.'));
            }}
            onCreateManualCard={(dumpId: string, draft: ExtractedIdeaDraft) => {
              void createManualCardFromDump(dumpId, draft)
                .then(async () => {
                  await refreshData();
                  notify('Manual card created');
                })
                .catch(() => notify('Could not create manual card.'));
            }}
            onNotify={notify}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Primary navigation">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'dump' ? 'nav-tab--active' : ''}`}
          onClick={() => setActiveTab('dump')}
        >
          <Mic size={20} />
          <span>Dump</span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === 'business' ? 'nav-tab--active' : ''}`}
          onClick={() => setActiveTab('business')}
        >
          <span className="nav-tab__icon-wrap">
            <Briefcase size={20} />
            {businessCards.length > 0 && <span className="nav-badge">{businessCards.length}</span>}
          </span>
          <span>Business</span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === 'content' ? 'nav-tab--active' : ''}`}
          onClick={() => setActiveTab('content')}
        >
          <span className="nav-tab__icon-wrap">
            <Sparkles size={20} />
            {contentCards.length > 0 && <span className="nav-badge">{contentCards.length}</span>}
          </span>
          <span>Content</span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === 'all' ? 'nav-tab--active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          <Inbox size={20} />
          <span>All Dumps</span>
        </button>
      </nav>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.undoCard && (
            <button type="button" className="toast__undo" onClick={() => void handleUndoDelete()}>
              Undo
            </button>
          )}
        </div>
      )}

      {showNoKeyModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Finish one-time setup">
          <div className="modal-card">
            <h3>Finish One-Time Setup</h3>
            <p className="helper-text">
              Your raw dump is already saved safely in <strong>All Dumps</strong>. To organize it automatically:
            </p>
            <ol className="setup-steps">
              <li>Pick Gemini (free tier or paid billing) or OpenAI API in Settings.</li>
              <li>Paste your API key once (it stays only on this iPhone).</li>
              <li>Tap Sync — or try Demo Mode right now without a key.</li>
            </ol>
            <div className="button-stack">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void handleTryDemoFromModal()}
              >
                Try Demo Mode
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setShowNoKeyModal(false);
                  setShowSettings(true);
                }}
              >
                Open Settings
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setShowNoKeyModal(false)}
              >
                Keep as Unsynced Draft
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsSheet
          settings={settings}
          demoItemCount={demoItemCount}
          onSaveSettings={updateAppSettings}
          onClearDemoData={handleClearDemo}
          onBackupImported={handleBackupImported}
          onClose={() => setShowSettings(false)}
          onNotify={notify}
        />
      )}
    </div>
  );
}
