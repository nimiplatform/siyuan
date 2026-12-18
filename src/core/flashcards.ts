import type {
  FlashcardRating,
  FlashcardState,
  SyBlock,
  SyDocument,
  SyNotebook,
  SyWorkspace,
} from './types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const TEN_MINUTES_DAYS = 10 / (24 * 60);

/**
 * Creates an initial FSRS-inspired Riff Flashcard state, due immediately for first review.
 */
export function createFlashcardState(
  front: string,
  back: string,
  now: Date = new Date(),
): FlashcardState {
  return {
    enabled: true,
    front: front.trim(),
    back: back.trim(),
    intervalDays: 0,
    stability: 1,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    dueAt: now.toISOString(),
    lastReviewedAt: null,
    lastRating: null,
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Computes the next spaced-repetition interval using FSRS-inspired stability & difficulty updates.
 */
export function scheduleFlashcard(
  card: FlashcardState,
  rating: FlashcardRating,
  now: Date = new Date(),
): FlashcardState {
  const prevStability = Math.max(0.5, card.stability || 1);
  const prevDifficulty = clamp(card.difficulty || 5, 1, 10);

  let nextStability = prevStability;
  let nextDifficulty = prevDifficulty;
  let nextIntervalDays = 1;
  let nextReps = card.reps;
  let nextLapses = card.lapses;

  if (rating === 'again') {
    nextLapses += 1;
    nextReps = 0;
    nextDifficulty = clamp(prevDifficulty + 1.2, 1, 10);
    nextStability = Math.max(0.4, prevStability * 0.45);
    nextIntervalDays = TEN_MINUTES_DAYS; // 10 minutes relearning step
  } else if (rating === 'hard') {
    nextReps += 1;
    nextDifficulty = clamp(prevDifficulty + 0.45, 1, 10);
    nextStability = card.reps === 0 ? 1 : Math.max(1, prevStability * 1.25);
    nextIntervalDays = Math.max(1, Math.round(nextStability));
  } else if (rating === 'good') {
    nextReps += 1;
    nextDifficulty = clamp(prevDifficulty - 0.15, 1, 10);
    const factor = 2.1 - (nextDifficulty - 1) * 0.08;
    nextStability = card.reps === 0 ? 3 : Math.max(2, prevStability * factor);
    nextIntervalDays = Math.max(1, Math.round(nextStability));
  } else {
    // easy
    nextReps += 1;
    nextDifficulty = clamp(prevDifficulty - 0.65, 1, 10);
    const factor = 2.9 - (nextDifficulty - 1) * 0.09;
    nextStability = card.reps === 0 ? 6 : Math.max(4, prevStability * factor);
    nextIntervalDays = Math.max(3, Math.round(nextStability));
  }

  const dueDate = new Date(now.getTime() + nextIntervalDays * MS_PER_DAY);

  return {
    ...card,
    enabled: true,
    intervalDays: Math.round(nextIntervalDays * 1000) / 1000,
    stability: Math.round(nextStability * 100) / 100,
    difficulty: Math.round(nextDifficulty * 100) / 100,
    reps: nextReps,
    lapses: nextLapses,
    dueAt: dueDate.toISOString(),
    lastReviewedAt: now.toISOString(),
    lastRating: rating,
  };
}

export function formatIntervalLabel(intervalDays: number, locale: 'zh' | 'en' = 'en'): string {
  if (intervalDays < 0.05) {
    const mins = Math.max(1, Math.round(intervalDays * 24 * 60));
    return locale === 'zh' ? `${mins} 分钟` : `${mins}m`;
  }
  if (intervalDays < 1) {
    const hrs = Math.max(1, Math.round(intervalDays * 24));
    return locale === 'zh' ? `${hrs} 小时` : `${hrs}h`;
  }
  const days = Math.round(intervalDays);
  if (days >= 30) {
    const months = Math.round((days / 30) * 10) / 10;
    return locale === 'zh' ? `${months} 个月` : `${months}mo`;
  }
  return locale === 'zh' ? `${days} 天` : `${days}d`;
}

export function previewNextIntervals(
  card: FlashcardState,
  locale: 'zh' | 'en' = 'en',
  now: Date = new Date(),
): Record<FlashcardRating, string> {
  return {
    again: formatIntervalLabel(scheduleFlashcard(card, 'again', now).intervalDays, locale),
    hard: formatIntervalLabel(scheduleFlashcard(card, 'hard', now).intervalDays, locale),
    good: formatIntervalLabel(scheduleFlashcard(card, 'good', now).intervalDays, locale),
    easy: formatIntervalLabel(scheduleFlashcard(card, 'easy', now).intervalDays, locale),
  };
}

export interface FlashcardDeckItem {
  readonly block: SyBlock;
  readonly doc: SyDocument;
  readonly notebook: SyNotebook | undefined;
  readonly card: FlashcardState;
  readonly isDue: boolean;
  readonly isMastered: boolean;
}

export interface FlashcardDeckSnapshot {
  readonly all: readonly FlashcardDeckItem[];
  readonly due: readonly FlashcardDeckItem[];
  readonly learning: readonly FlashcardDeckItem[];
  readonly mastered: readonly FlashcardDeckItem[];
}

export function collectFlashcardDeck(
  workspace: SyWorkspace,
  options: {
    readonly notebookId?: string | null;
    readonly now?: Date;
  } = {},
): FlashcardDeckSnapshot {
  const nowMs = (options.now ?? new Date()).getTime();
  const nbMap = new Map(workspace.notebooks.map((nb) => [nb.id, nb]));

  const all: FlashcardDeckItem[] = [];

  for (const doc of workspace.documents) {
    if (options.notebookId && doc.notebookId !== options.notebookId) continue;
    const notebook = nbMap.get(doc.notebookId);
    for (const block of doc.blocks) {
      if (!block.flashcard?.enabled) continue;
      const dueMs = Date.parse(block.flashcard.dueAt);
      const isDue = Number.isNaN(dueMs) || dueMs <= nowMs;
      const isMastered = block.flashcard.reps >= 2 && block.flashcard.intervalDays >= 5;
      all.push({
        block,
        doc,
        notebook,
        card: block.flashcard,
        isDue,
        isMastered,
      });
    }
  }

  all.sort((a, b) => Date.parse(a.card.dueAt) - Date.parse(b.card.dueAt));

  return {
    all,
    due: all.filter((item) => item.isDue),
    learning: all.filter((item) => !item.isMastered),
    mastered: all.filter((item) => item.isMastered),
  };
}
