import type { IdeaCardRecord } from '../types';

function binLabel(category: IdeaCardRecord['category']): string {
  return category === 'business' ? 'Business' : 'Content';
}

export function formatSummaryCopy(card: IdeaCardRecord): string {
  const steps = card.firstSteps.map((step, i) => `${i + 1}. ${step.text}`).join('\n');
  return `[${binLabel(card.category)}] ${card.title}\n\n${card.summary}\n\nFirst steps to make it happen:\n${steps}`;
}

export function formatAiPromptCopy(card: IdeaCardRecord): string {
  const steps = card.firstSteps.map((step, i) => `${i + 1}. ${step.text}`).join('\n');
  return `I captured this ${binLabel(card.category).toLowerCase()} idea and want help turning it into real momentum without feeling overwhelmed.

Title: ${card.title}
Summary: ${card.summary}

Starter steps:
${steps}

Original raw brain dump:
"${card.originalDumpText}"

Please help me turn Step 1 into a concrete action I can finish in under 30 minutes today. Keep your response warm, practical, and concise, and ask me at most 2 clarifying questions before we dive deeper.`;
}
