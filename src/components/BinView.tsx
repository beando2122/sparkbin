import type { BinCategory, IdeaCardRecord } from '../types';
import { IdeaCard } from './IdeaCard';

export interface BinViewProps {
  category: BinCategory;
  cards: IdeaCardRecord[];
  onToggleStep: (cardId: string, stepId: string) => void;
  onMoveCategory: (cardId: string, target: BinCategory) => void;
  onUpdateCard: (
    cardId: string,
    patch: { title: string; summary: string; firstSteps: IdeaCardRecord['firstSteps'] },
  ) => void;
  onDeleteCard: (cardId: string) => void;
  onNotify: (message: string) => void;
}

export function BinView({
  category,
  cards,
  onToggleStep,
  onMoveCategory,
  onUpdateCard,
  onDeleteCard,
  onNotify,
}: BinViewProps) {
  const isBusiness = category === 'business';
  const title = isBusiness ? 'Business Ideas' : 'Content Ideas';
  const subtitle = isBusiness
    ? 'Offers, products, and projects with clear starter steps.'
    : 'Videos, posts, series, and stories ready to draft or film.';

  return (
    <section className="view-section" aria-label={title}>
      <header className="view-header">
        <h2>{title}</h2>
        <p className="view-subtitle">{subtitle}</p>
      </header>

      {cards.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state__title">No {category} cards yet</p>
          <p className="empty-state__body">
            Dump a thought in the Dump tab and tap Sync. SparkBin will summarize it and file it here automatically.
          </p>
        </div>
      ) : (
        <div className="card-stack">
          {cards.map((card) => (
            <IdeaCard
              key={card.id}
              card={card}
              onToggleStep={onToggleStep}
              onMoveCategory={onMoveCategory}
              onUpdateCard={onUpdateCard}
              onDeleteCard={onDeleteCard}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}
    </section>
  );
}
