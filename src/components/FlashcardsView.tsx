import { useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Eye, Layers, RotateCcw } from 'lucide-react';
import {
  collectFlashcardDeck,
  formatIntervalLabel,
  previewNextIntervals,
} from '@/core/flashcards';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, FlashcardRating, SyWorkspace } from '@/core/types';

export interface FlashcardsViewProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly workspace: SyWorkspace;
  readonly onRateFlashcard: (
    docId: string,
    blockId: string,
    rating: FlashcardRating,
  ) => void;
  readonly onJumpToTarget: (docId: string, blockId: string) => void;
}

export function FlashcardsView({
  copy,
  locale,
  workspace,
  onRateFlashcard,
  onJumpToTarget,
}: FlashcardsViewProps) {
  const [notebookFilter, setNotebookFilter] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);

  const deck = useMemo(
    () => collectFlashcardDeck(workspace, { notebookId: notebookFilter }),
    [workspace, notebookFilter],
  );

  const activeCard = deck.due[0] ?? null;
  const intervals = activeCard
    ? previewNextIntervals(activeCard.card, locale)
    : null;

  const handleRate = (rating: FlashcardRating) => {
    if (!activeCard) return;
    onRateFlashcard(activeCard.doc.id, activeCard.block.id, rating);
    setRevealed(false);
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto p-6"
      style={{ backgroundColor: 'var(--sy-bg)' }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header & Deck Stats */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-bold m-0 flex items-center gap-2">
              <Layers size={18} style={{ color: 'var(--sy-accent)' }} />
              <span>{copy.flashcardsTitle}</span>
            </h1>
            <p className="text-xs m-0 mt-1" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh'
                ? '使用 FSRS 稳定性与难度曲线安排间隔复习，所有闪卡直接关联原始块 ID。'
                : 'FSRS stability & difficulty spaced-repetition scheduling directly linked to source Block IDs.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <StatPill label={copy.dueCount} value={deck.due.length} tone="accent" />
            <StatPill label={copy.learningCount} value={deck.learning.length} tone="amber" />
            <StatPill label={copy.masteredCount} value={deck.mastered.length} tone="emerald" />
          </div>
        </div>

        {/* Notebook Filter */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setNotebookFilter(null);
              setRevealed(false);
            }}
            className="px-3 py-1 rounded-full text-xs font-medium border cursor-pointer"
            style={{
              backgroundColor:
                notebookFilter === null ? 'var(--sy-accent-soft)' : 'var(--sy-surface)',
              borderColor: notebookFilter === null ? 'var(--sy-accent)' : 'var(--sy-border)',
              color: notebookFilter === null ? 'var(--sy-accent)' : 'var(--sy-text-secondary)',
            }}
          >
            {copy.allNotebooks} ({deck.all.length})
          </button>
          {workspace.notebooks.map((nb) => {
            const active = notebookFilter === nb.id;
            return (
              <button
                key={nb.id}
                type="button"
                onClick={() => {
                  setNotebookFilter(active ? null : nb.id);
                  setRevealed(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--sy-surface)' : 'var(--sy-surface-subtle)',
                  borderColor: active ? nb.color : 'var(--sy-border)',
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: nb.color }}
                />
                <span>{locale === 'zh' ? nb.nameZh : nb.name}</span>
              </button>
            );
          })}
        </div>

        {/* Active Review Stage */}
        <section
          className="rounded-2xl border p-6 shadow-xs space-y-5"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          {activeCard ? (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: activeCard.notebook?.color ?? '#d23f31' }}
                  />
                  <span className="font-semibold">{activeCard.doc.title}</span>
                  <span
                    className="font-mono text-[11px] px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--sy-surface-subtle)',
                      color: 'var(--sy-muted)',
                    }}
                  >
                    {activeCard.block.id}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onJumpToTarget(activeCard.doc.id, activeCard.block.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
                  style={{ color: 'var(--sy-accent)' }}
                >
                  <ExternalLink size={12} />
                  <span>{copy.jumpToSource}</span>
                </button>
              </div>

              {/* Front Question */}
              <div
                className="rounded-xl p-5 border"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider mb-2"
                  style={{ color: 'var(--sy-muted)' }}
                >
                  {locale === 'zh' ? '提示问题' : 'Prompt'}
                </div>
                <p className="text-base font-semibold leading-relaxed m-0">
                  {activeCard.card.front || activeCard.block.content}
                </p>
              </div>

              {/* Reveal or Answer + 4 FSRS Rating Buttons */}
              {!revealed ? (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    data-testid="sy-flashcard-reveal-btn"
                    onClick={() => setRevealed(true)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--sy-accent)' }}
                  >
                    <Eye size={15} />
                    <span>{copy.showAnswer}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    className="rounded-xl p-5 border-l-4"
                    style={{
                      backgroundColor: 'var(--sy-emerald-soft)',
                      borderLeftColor: 'var(--sy-emerald)',
                    }}
                  >
                    <div
                      className="text-[11px] font-semibold uppercase tracking-wider mb-1.5"
                      style={{ color: 'var(--sy-emerald)' }}
                    >
                      {locale === 'zh' ? '参考答案' : 'Answer'}
                    </div>
                    <p className="text-sm leading-relaxed m-0 whitespace-pre-wrap">
                      {activeCard.card.back || activeCard.block.content}
                    </p>
                  </div>

                  {intervals && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <RatingButton
                        label={copy.reviewAgain}
                        interval={intervals.again}
                        accent="var(--sy-accent)"
                        soft="var(--sy-accent-soft)"
                        onClick={() => handleRate('again')}
                      />
                      <RatingButton
                        label={copy.reviewHard}
                        interval={intervals.hard}
                        accent="var(--sy-amber)"
                        soft="var(--sy-amber-soft)"
                        onClick={() => handleRate('hard')}
                      />
                      <RatingButton
                        label={copy.reviewGood}
                        interval={intervals.good}
                        accent="var(--sy-blue)"
                        soft="var(--sy-blue-soft)"
                        onClick={() => handleRate('good')}
                      />
                      <RatingButton
                        label={copy.reviewEasy}
                        interval={intervals.easy}
                        accent="var(--sy-emerald)"
                        soft="var(--sy-emerald-soft)"
                        onClick={() => handleRate('easy')}
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2
                size={36}
                className="mx-auto"
                style={{ color: 'var(--sy-emerald)' }}
              />
              <div className="text-sm font-semibold">{copy.allCaughtUp}</div>
              <p className="text-xs m-0" style={{ color: 'var(--sy-muted)' }}>
                {locale === 'zh'
                  ? '可以在大纲编辑器中将任意块标记为闪卡，或用 AI 知识综合器从文档自动提炼新卡片。'
                  : 'Mark any block in the Editor as a Flashcard, or use AI Synthesizer to extract new Q&A cards.'}
              </p>
            </div>
          )}
        </section>

        {/* All Cards Table */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider m-0" style={{ color: 'var(--sy-muted)' }}>
            {locale === 'zh'
              ? `全部闪卡 (${deck.all.length})`
              : `All Cards in Deck (${deck.all.length})`}
          </h2>
          <div className="space-y-2">
            {deck.all.map((item) => (
              <div
                key={item.block.id}
                className="p-3.5 rounded-xl border flex items-center justify-between gap-3"
                style={{
                  backgroundColor: 'var(--sy-surface)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold truncate">{item.card.front}</div>
                  <div
                    className="flex items-center gap-2 text-[11px] flex-wrap"
                    style={{ color: 'var(--sy-muted)' }}
                  >
                    <span>{item.doc.title}</span>
                    <span>·</span>
                    <span className="font-mono">{item.block.id}</span>
                    <span>·</span>
                    <span>
                      {locale === 'zh' ? '复习次数' : 'Reps'}: {item.card.reps}
                    </span>
                    <span>·</span>
                    <span>
                      {item.isDue
                        ? locale === 'zh'
                          ? '已到期'
                          : 'Due now'
                        : `${locale === 'zh' ? '间隔' : 'Interval'} ${formatIntervalLabel(item.card.intervalDays, locale)}`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToTarget(item.doc.id, item.block.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--sy-surface-subtle)',
                    borderColor: 'var(--sy-border)',
                  }}
                >
                  <RotateCcw size={11} />
                  <span>{copy.jumpToSource}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function StatPill({
  label,
  value,
  tone,
}: {
  readonly label: string;
  readonly value: number;
  readonly tone: 'accent' | 'amber' | 'emerald';
}) {
  const colorMap = {
    accent: { fg: 'var(--sy-accent)', bg: 'var(--sy-accent-soft)' },
    amber: { fg: 'var(--sy-amber)', bg: 'var(--sy-amber-soft)' },
    emerald: { fg: 'var(--sy-emerald)', bg: 'var(--sy-emerald-soft)' },
  }[tone];
  return (
    <div
      className="px-3 py-1.5 rounded-lg text-center min-w-20"
      style={{ backgroundColor: colorMap.bg }}
    >
      <div className="text-base font-bold tabular-nums" style={{ color: colorMap.fg }}>
        {value}
      </div>
      <div className="text-[11px]" style={{ color: 'var(--sy-text-secondary)' }}>
        {label}
      </div>
    </div>
  );
}

function RatingButton({
  label,
  interval,
  accent,
  soft,
  onClick,
}: {
  readonly label: string;
  readonly interval: string;
  readonly accent: string;
  readonly soft: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="p-3 rounded-xl border text-center cursor-pointer transition-transform active:scale-98"
      style={{
        backgroundColor: soft,
        borderColor: accent,
        color: accent,
      }}
    >
      <div className="text-sm font-bold">{label}</div>
      <div className="text-[11px] font-mono opacity-85 mt-0.5">{interval}</div>
    </button>
  );
}
