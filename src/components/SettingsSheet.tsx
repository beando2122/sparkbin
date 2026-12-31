import { useEffect, useState } from 'react';
import { Download, KeyRound, ShieldAlert, Trash2, Upload, X } from 'lucide-react';
import { testProviderConnection } from '../ai/client';
import {
  BackupFormatError,
  countUnsyncedAudioDumps,
  exportBackupJson,
  importBackupJson,
} from '../storage/backup';
import type { AIProviderId, AppSettings } from '../types';

export interface SettingsSheetProps {
  settings: AppSettings;
  demoItemCount: number;
  onSaveSettings: (next: AppSettings) => void;
  onClearDemoData: () => Promise<void>;
  onBackupImported: (provider: AIProviderId | undefined, mode: 'merge' | 'replace') => Promise<void>;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function SettingsSheet({
  settings,
  demoItemCount,
  onSaveSettings,
  onClearDemoData,
  onBackupImported,
  onClose,
  onNotify,
}: SettingsSheetProps) {
  const [provider, setProvider] = useState<AIProviderId>(settings.provider);
  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [openaiApiKey, setOpenaiApiKey] = useState(settings.openaiApiKey);
  const [testState, setTestState] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [unsyncedAudioCount, setUnsyncedAudioCount] = useState(0);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pendingImportText, setPendingImportText] = useState<string | null>(null);

  useEffect(() => {
    setProvider(settings.provider);
  }, [settings.provider]);

  useEffect(() => {
    void countUnsyncedAudioDumps().then(setUnsyncedAudioCount);
  }, []);

  const draftSettings: AppSettings = {
    ...settings,
    provider,
    geminiApiKey: geminiApiKey.trim(),
    openaiApiKey: openaiApiKey.trim(),
  };

  const handleSave = () => {
    onSaveSettings(draftSettings);
    onNotify('Settings saved on this iPhone');
  };

  const handleTest = async () => {
    setTesting(true);
    setTestState(null);
    try {
      await testProviderConnection(draftSettings);
      onSaveSettings(draftSettings);
      setTestState(
        provider === 'demo'
          ? 'Demo Mode runs locally on your iPhone — ready to try!'
          : 'Connection verified! Settings saved locally.',
      );
    } catch (err) {
      setTestState(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleExport = async () => {
    try {
      const json = await exportBackupJson(settings.provider);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const fileName = `sparkbin-backup-${dateStamp}.json`;
      const blob = new Blob([json], { type: 'application/json' });

      if (
        typeof File !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      ) {
        const file = new File([blob], fileName, { type: 'application/json' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'SparkBin Backup' });
          onNotify('Backup ready to save (API key excluded)');
          return;
        }
      }

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('Backup downloaded (API key excluded)');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onNotify('Could not export backup.');
      }
    }
  };

  const performImport = async (jsonText: string, mode: 'merge' | 'replace') => {
    try {
      const result = await importBackupJson(jsonText, mode);
      await onBackupImported(result.preferences.provider, mode);
      onNotify(
        `Imported ${result.importedDumps} dump${result.importedDumps === 1 ? '' : 's'} & ${result.importedIdeas} card${result.importedIdeas === 1 ? '' : 's'}`,
      );
      setPendingImportText(null);
      setConfirmReplace(false);
    } catch (err) {
      onNotify(err instanceof BackupFormatError ? err.message : 'Could not import backup file.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      onNotify('Could not read backup file.');
      return;
    }
    if (importMode === 'replace') {
      setPendingImportText(text);
      setConfirmReplace(true);
      return;
    }
    await performImport(text, 'merge');
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="modal-card settings-sheet">
        <div className="settings-sheet__header">
          <h3>Settings</h3>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <section className="settings-group">
          <h4>
            <KeyRound size={16} aria-hidden="true" /> AI Summarizer (stored only on this iPhone)
          </h4>
          <label className="field-label">
            Provider
            <select
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as AIProviderId);
                setTestState(null);
              }}
            >
              <option value="gemini">Google Gemini (gemini-3.5-flash-lite)</option>
              <option value="openai">OpenAI (gpt-4o-mini + Whisper)</option>
              <option value="demo">Demo Mode (local sample organizer)</option>
            </select>
          </label>

          {provider === 'gemini' && (
            <label className="field-label">
              Gemini API Key
              <input
                type="password"
                autoComplete="off"
                placeholder="Paste key from Google AI Studio"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
              />
            </label>
          )}

          {provider === 'openai' && (
            <label className="field-label">
              OpenAI API Key
              <input
                type="password"
                autoComplete="off"
                placeholder="sk-..."
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
              />
            </label>
          )}

          <div className="privacy-note">
            <ShieldAlert size={16} aria-hidden="true" />
            <p>
              <strong>Privacy note:</strong> Google’s unpaid free tier for Gemini allows submitted text and
              audio to be used to improve Google models. For sensitive business ideas, enable Gemini{' '}
              <strong>paid billing</strong> or use the <strong>OpenAI API</strong> (which does not train on
              API submissions by default).
            </p>
          </div>

          <div className="button-row">
            <button type="button" className="btn btn--primary" onClick={handleSave}>
              Save Settings
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={testing}
              onClick={() => void handleTest()}
            >
              {testing ? 'Testing…' : 'Test Connection'}
            </button>
          </div>
          {testState && <p className="helper-text">{testState}</p>}
        </section>

        <section className="settings-group">
          <h4>Install on iPhone Home Screen</h4>
          <p className="helper-text">
            Open SparkBin in Safari, tap <strong>Share</strong>, then tap{' '}
            <strong>Add to Home Screen</strong> for full-screen launch and separate permanent app storage.
          </p>
        </section>

        <section className="settings-group">
          <h4>Demo Items</h4>
          <p className="helper-text">
            {demoItemCount > 0
              ? `${demoItemCount} demo item${demoItemCount === 1 ? '' : 's'} currently saved on this iPhone.`
              : 'No demo items saved right now.'}
          </p>
          <button
            type="button"
            className="btn btn--secondary"
            disabled={demoItemCount === 0}
            onClick={() => void onClearDemoData()}
          >
            <Trash2 size={15} />
            <span>Clear Demo Items</span>
          </button>
        </section>

        <section className="settings-group">
          <h4>Local Backup (iPhone Files)</h4>
          <p className="helper-text">
            Exports dumps, summarized cards, and checkmarks as text-only JSON. Your API key and raw audio
            clips are never included.
          </p>
          {unsyncedAudioCount > 0 && (
            <p className="warning-banner">
              {unsyncedAudioCount} unsynced dump{unsyncedAudioCount === 1 ? '' : 's'} contain audio clips
              that won’t be included in this text backup — sync them first to keep the transcripts.
            </p>
          )}
          <div className="button-row">
            <button type="button" className="btn btn--secondary" onClick={() => void handleExport()}>
              <Download size={15} />
              <span>Export JSON Backup</span>
            </button>
          </div>

          <label className="field-label">
            Import mode
            <select
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
            >
              <option value="merge">Merge by ID (keeps newer edits)</option>
              <option value="replace">Replace all local data</option>
            </select>
          </label>
          <label className="btn btn--secondary file-btn">
            <Upload size={15} />
            <span>Import JSON Backup</span>
            <input type="file" accept="application/json,.json" hidden onChange={(e) => void handleFileChange(e)} />
          </label>

          {confirmReplace && pendingImportText && (
            <div className="warning-banner">
              <p>
                Replace mode will wipe all existing dumps, cards, and queued unsynced audio clips on this iPhone.
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn--danger btn--compact"
                  onClick={() => void performImport(pendingImportText, 'replace')}
                >
                  Confirm Replace
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--compact"
                  onClick={() => {
                    setConfirmReplace(false);
                    setPendingImportText(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
