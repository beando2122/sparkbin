import { useEffect, useState } from 'react';
import { Mic, Send, Square, X } from 'lucide-react';
import type { StagedAudioClip } from '../sync/syncDump';
import { useVoiceCapture } from '../voice/useVoiceCapture';

const DRAFT_STORAGE_KEY = 'sparkbin.draftText.v1';

export interface DumpViewProps {
  hidden?: boolean;
  isSyncing: boolean;
  providerLabel: string;
  onSyncDump: (input: {
    rawText: string;
    audioClips: StagedAudioClip[];
    onLocalSaved: () => void;
  }) => Promise<void>;
}

function loadDraftText(): string {
  try {
    return localStorage.getItem(DRAFT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export function DumpView({ hidden = false, isSyncing, providerLabel, onSyncDump }: DumpViewProps) {
  const [text, setText] = useState<string>(() => loadDraftText());
  const [clips, setClips] = useState<StagedAudioClip[]>([]);

  useEffect(() => {
    try {
      if (text) {
        localStorage.setItem(DRAFT_STORAGE_KEY, text);
      } else {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore localStorage quota errors
    }
  }, [text]);

  const voice = useVoiceCapture({
    text,
    onTextChange: setText,
    onAudioClipReady: (clip) => {
      setClips((prev) => [...prev, clip]);
    },
  });

  const canSync = !isSyncing && voice.mode === 'idle' && (text.trim().length > 0 || clips.length > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSync) return;
    const payloadText = text;
    const payloadClips = clips;
    await onSyncDump({
      rawText: payloadText,
      audioClips: payloadClips,
      onLocalSaved: () => {
        setText('');
        setClips([]);
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {
          // ignore
        }
      },
    });
  };

  return (
    <section className="view-section dump-view" aria-label="Brain Dump" hidden={hidden}>
      <header className="view-header">
        <h2>Let it out</h2>
        <p className="view-subtitle">
          Ramble freely by voice or text. Tap Sync and SparkBin sorts it into Business or Content with 3 starter steps.
        </p>
      </header>

      <form className="dump-composer" onSubmit={(e) => void handleSubmit(e)}>
        <div className="dump-textarea-wrap">
          <textarea
            aria-label="Brain dump input"
            className="dump-textarea"
            rows={7}
            placeholder="What’s on your mind? A product idea, a reel you want to film, or five thoughts tangled together..."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {voice.interimText && (
            <p className="voice-interim" aria-live="polite">
              {voice.interimText}
            </p>
          )}
        </div>

        {voice.fallbackNotice && voice.mode === 'recording_audio' && (
          <p className="notice-banner">{voice.fallbackNotice}</p>
        )}

        {voice.remainingWarningSeconds !== null && voice.mode === 'recording_audio' && (
          <p className="warning-banner" role="status">
            Clip limit reached in {voice.remainingWarningSeconds}s — tap Stop to save and record another.
          </p>
        )}

        {voice.error && <p className="inline-error">{voice.error}</p>}

        {clips.length > 0 && (
          <div className="staged-clips" aria-label="Recorded voice clips">
            {clips.map((clip, idx) => (
              <span key={`${clip.durationMs}-${idx}`} className="clip-chip">
                <Mic size={13} />
                <span>
                  Clip {idx + 1} · {formatDuration(clip.durationMs)}
                </span>
                <button
                  type="button"
                  className="clip-chip__remove"
                  aria-label={`Remove clip ${idx + 1}`}
                  onClick={() => setClips((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="dump-controls">
          <button
            type="button"
            className={`btn btn--record ${voice.mode !== 'idle' ? 'btn--recording' : ''}`}
            onClick={voice.toggle}
          >
            {voice.mode !== 'idle' ? <Square size={18} /> : <Mic size={18} />}
            <span>
              {voice.mode === 'live_speech'
                ? 'Stop Listening'
                : voice.mode === 'recording_audio'
                  ? `Stop (${formatDuration(voice.elapsedMs)})`
                  : 'Record Voice'}
            </span>
          </button>

          <button type="submit" className="btn btn--primary btn--sync" disabled={!canSync}>
            <Send size={17} />
            <span>{isSyncing ? 'Syncing…' : 'Sync'}</span>
          </button>
        </div>

        <p className="helper-text dump-hint">
          Tip: You can also use your iPhone keyboard mic anytime · Mode: <strong>{providerLabel}</strong>
        </p>
      </form>
    </section>
  );
}
