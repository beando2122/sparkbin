import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { copyTextToClipboard } from '../copy/clipboard';
import { formatAiPromptCopy, formatSummaryCopy } from '../copy/formatters';
import type { BinCategory, IdeaCardRecord } from '../types';

export interface IdeaCardProps {
  card: IdeaCardRecord;
  onToggleStep: (cardId: string, stepId: string) => void;
  onMoveCategory: (cardId: string, target: BinCategory) => void;
  onUpdateCard: (
    cardId: string,
    patch: { title: string; summary: string; firstSteps: IdeaCardRecord['firstSteps'] },
  ) => void;
  onDeleteCard: (cardId: string) => void;
  onNotify: (message: string) => void;
}

export function IdeaCard({
  card,
  onToggleStep,
  onMoveCategory,
  onUpdateCard,
  onDeleteCard,
  onNotify,
}: IdeaCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'summary' | 'prompt' | null>(null);
  const [draftTitle, setDraftTitle] = useState(card.title);
  const [draftSummary, setDraftSummary] = useState(card.summary);
  const [draftSteps, setDraftSteps] = useState<string[]>(card.firstSteps.map((s) => s.text));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraftTitle(card.title);
      setDraftSummary(card.summary);
      setDraftSteps(card.firstSteps.map((s) => s.text));
    }
  }, [card, isEditing]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const targetCategory: BinCategory = card.category === 'business' ? 'content' : 'business';
  const targetLabel = targetCategory === 'content' ? 'Content' : 'Business';

  const handleCopy = async (mode: 'summary' | 'prompt') => {
    const payload = mode === 'summary' ? formatSummaryCopy(card) : formatAiPromptCopy(card);
    const ok = await copyTextToClipboard(payload);
    if (!ok) {
      onNotify('Could not copy automatically — please select and copy.');
      return;
    }
    setCopiedMode(mode);
    onNotify(mode === 'summary' ? 'Copied summary' : 'Copied AI prompt');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopiedMode(null), 1800);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const updatedSteps: IdeaCardRecord['firstSteps'] = [
      { ...card.firstSteps[0], text: draftSteps[0]?.trim() || card.firstSteps[0].text },
      { ...card.firstSteps[1], text: draftSteps[1]?.trim() || card.firstSteps[1].text },
      { ...card.firstSteps[2], text: draftSteps[2]?.trim() || card.firstSteps[2].text },
    ];
    onUpdateCard(card.id, {
      title: draftTitle.trim() || card.title,
      summary: draftSummary.trim() || card.summary,
      firstSteps: updatedSteps,
    });
    setIsEditing(false);
  };

  const formattedDate = new Date(card.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

  return (
    <article className={`idea-card idea-card--${card.category}`}>
      <div className="idea-card__header">
        <div className="idea-card__badges">
          <span className={`pill pill--${card.category}`}>
            {card.category === 'business' ? 'Business' : 'Content'}
          </span>
          {card.isDemo && <span className="pill pill--demo">Demo</span>}
        </div>
        <span className="idea-card__date">{formattedDate}</span>
      </div>

      {isEditing ? (
        <form className="idea-card__edit-form" onSubmit={handleSaveEdit}>
          <label className="field-label">
            Idea title
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
            />
          </label>
          <label className="field-label">
            Summary
            <textarea
              rows={3}
              value={draftSummary}
              onChange={(e) => setDraftSummary(e.target.value)}
            />
          </label>
          {draftSteps.map((stepText, idx) => (
            <label key={card.firstSteps[idx].id} className="field-label">
              Step {idx + 1}
              <input
                type="text"
                value={stepText}
                onChange={(e) => {
                  const next = [...draftSteps];
                  next[idx] = e.target.value;
                  setDraftSteps(next);
                }}
              />
            </label>
          ))}
          <div className="button-row">
            <button type="submit" className="btn btn--primary">
              Save changes
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setIsEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <h3 className="idea-card__title">{card.title}</h3>
          <p className="idea-card__summary">{card.summary}</p>

          <div className="idea-card__steps-section">
            <p className="idea-card__steps-heading">First steps to make it happen</p>
            <ul className="step-list">
              {card.firstSteps.map((step) => (
                <li key={step.id} className="step-item">
                  <label className={`step-label ${step.done ? 'step-label--done' : ''}`}>
                    <input
                      type="checkbox"
                      checked={step.done}
                      onChange={() => onToggleStep(card.id, step.id)}
                    />
                    <span>{step.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <div className="idea-card__copy-row">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void handleCopy('summary')}
            >
              {copiedMode === 'summary' ? <Check size={16} /> : <Copy size={16} />}
              <span>{copiedMode === 'summary' ? 'Copied ✓' : 'Copy Summary'}</span>
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleCopy('prompt')}
            >
              {copiedMode === 'prompt' ? <Check size={16} /> : <Sparkles size={16} />}
              <span>{copiedMode === 'prompt' ? 'Copied ✓' : 'Copy AI Prompt'}</span>
            </button>
          </div>

          <div className="idea-card__footer">
            <button
              type="button"
              className="text-btn"
              onClick={() => setShowOriginal((prev) => !prev)}
            >
              {showOriginal ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              <span>Original dump</span>
            </button>
            <button
              type="button"
              className="text-btn"
              onClick={() => onMoveCategory(card.id, targetCategory)}
            >
              <ArrowLeftRight size={14} />
              <span>Move to {targetLabel}</span>
            </button>
            <button
              type="button"
              className="text-btn"
              aria-label="Edit card"
              onClick={() => setIsEditing(true)}
            >
              <Pencil size={14} />
              <span>Edit</span>
            </button>
            <button
              type="button"
              className="text-btn text-btn--danger"
              aria-label="Delete card"
              onClick={() => onDeleteCard(card.id)}
            >
              <Trash2 size={14} />
              <span>Delete</span>
            </button>
          </div>

          {showOriginal && (
            <div className="original-dump-drawer">
              <p>{card.originalDumpText}</p>
            </div>
          )}
        </>
      )}
    </article>
  );
}
