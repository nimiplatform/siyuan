import { useMemo } from 'react';
import { ExternalLink, SearchCode } from 'lucide-react';
import type { WorkspaceBlockIndex } from '@/core/blocks';
import type { UiCopy } from '@/core/i18n';
import { executeBlockQuery, QUERY_PRESETS } from '@/core/query';
import type { AppLocale, SyWorkspace } from '@/core/types';
import { InlineBlockRenderer } from './InlineBlockRenderer';

export interface QueryStudioViewProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly workspace: SyWorkspace;
  readonly index: WorkspaceBlockIndex;
  readonly query: string;
  readonly onChangeQuery: (next: string) => void;
  readonly onJumpToTarget: (docId: string, blockId?: string) => void;
  readonly onTagClick: (tag: string) => void;
}

export function QueryStudioView({
  copy,
  locale,
  workspace,
  index,
  query,
  onChangeQuery,
  onJumpToTarget,
  onTagClick,
}: QueryStudioViewProps) {
  const result = useMemo(() => executeBlockQuery(workspace, query), [workspace, query]);

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto p-6"
      style={{ backgroundColor: 'var(--sy-bg)' }}
    >
      <div className="max-w-4xl mx-auto space-y-5">
        <div>
          <h1 className="text-lg font-bold m-0 flex items-center gap-2">
            <SearchCode size={18} style={{ color: 'var(--sy-accent)' }} />
            <span>{copy.queryTitle}</span>
          </h1>
          <p className="text-xs m-0 mt-1" style={{ color: 'var(--sy-muted)' }}>
            {locale === 'zh'
              ? '支持组合语法：type:todo status:open、#architecture、notebook:engineering、attr:priority=high、has:flashcard、has:ref 及全文关键词。'
              : 'Combine filters: type:todo status:open, #architecture, notebook:engineering, attr:priority=high, has:flashcard, has:ref, or free text.'}
          </p>
        </div>

        {/* Query Bar + Presets */}
        <section
          className="rounded-xl border p-4 space-y-3"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Block Query Input"
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder={copy.queryPlaceholder}
              className="flex-1 px-3 py-2 rounded-lg border text-sm font-mono outline-none"
              style={{
                backgroundColor: 'var(--sy-bg)',
                borderColor: 'var(--sy-border-strong)',
                color: 'var(--sy-text)',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => onChangeQuery('')}
                className="px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                {locale === 'zh' ? '清空' : 'Clear'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {QUERY_PRESETS.map((preset) => {
              const active = query.trim() === preset.query;
              return (
                <button
                  key={preset.query}
                  type="button"
                  onClick={() => onChangeQuery(preset.query)}
                  className="px-2.5 py-1 rounded-full text-xs font-mono border cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'var(--sy-accent-soft)'
                      : 'var(--sy-surface-subtle)',
                    borderColor: active ? 'var(--sy-accent)' : 'var(--sy-border)',
                    color: active ? 'var(--sy-accent)' : 'var(--sy-text-secondary)',
                  }}
                >
                  {locale === 'zh' ? preset.labelZh : preset.labelEn} · {preset.query}
                </button>
              );
            })}
          </div>

          {/* Equivalent SQL preview */}
          <div
            className="rounded-lg p-3 border space-y-1"
            style={{
              backgroundColor: 'var(--sy-code-bg)',
              borderColor: 'var(--sy-border)',
            }}
          >
            <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
              <span>{copy.sqlPreviewLabel}</span>
              <span>
                {result.hits.length} / {result.totalBlocksScanned} {copy.queryMatches}
              </span>
            </div>
            <pre
              className="m-0 text-xs font-mono overflow-x-auto"
              style={{ color: 'var(--sy-code-text)' }}
            >
              {result.parsed.sqlPreview}
            </pre>
          </div>
        </section>

        {/* Results */}
        <section data-testid="sy-query-results" className="space-y-2.5">
          {result.hits.length === 0 ? (
            <div
              className="p-8 rounded-xl border text-center text-xs"
              style={{
                backgroundColor: 'var(--sy-surface)',
                borderColor: 'var(--sy-border)',
                color: 'var(--sy-muted)',
              }}
            >
              {locale === 'zh'
                ? '没有符合当前条件的内容块。'
                : 'No blocks match the current query.'}
            </div>
          ) : (
            result.hits.map((hit) => (
              <div
                key={hit.block.id}
                className="p-4 rounded-xl border space-y-2"
                style={{
                  backgroundColor: 'var(--sy-surface)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: hit.notebook?.color ?? '#d23f31' }}
                    />
                    <span className="font-semibold truncate">{hit.doc.title}</span>
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase"
                      style={{
                        backgroundColor: 'var(--sy-surface-subtle)',
                        color: 'var(--sy-text-secondary)',
                      }}
                    >
                      {hit.block.type}
                      {hit.block.type === 'todo'
                        ? hit.block.checked
                          ? ':done'
                          : ':open'
                        : ''}
                    </span>
                    <span
                      className="font-mono text-[10px]"
                      style={{ color: 'var(--sy-muted)' }}
                    >
                      {hit.block.id}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJumpToTarget(hit.doc.id, hit.block.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--sy-accent-soft)',
                      color: 'var(--sy-accent)',
                    }}
                  >
                    <ExternalLink size={12} />
                    <span>{copy.openInEditor}</span>
                  </button>
                </div>

                <div className="text-sm">
                  <InlineBlockRenderer
                    content={hit.block.content}
                    index={index}
                    onJumpToTarget={onJumpToTarget}
                    onTagClick={onTagClick}
                  />
                </div>

                {(Object.keys(hit.block.attrs).length > 0 || hit.matchedTags.length > 0) && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {Object.entries(hit.block.attrs).map(([k, v]) => (
                      <span
                        key={k}
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                        style={{
                          backgroundColor: 'var(--sy-surface-subtle)',
                          borderColor: 'var(--sy-border)',
                          color: 'var(--sy-text-secondary)',
                        }}
                      >
                        {k}={v}
                      </span>
                    ))}
                    {hit.matchedTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--sy-blue-soft)',
                          color: 'var(--sy-blue)',
                        }}
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
