import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  Copy,
  Edit3,
  Hash,
  IndentDecrease,
  IndentIncrease,
  Layers,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import { collectDocumentTags, type WorkspaceBlockIndex } from '@/core/blocks';
import type { UiCopy } from '@/core/i18n';
import {
  BLOCK_TYPE_OPTIONS,
  type AppLocale,
  type CalloutTone,
  type SyBlock,
  type SyBlockType,
  type SyDocument,
  type SyNotebook,
} from '@/core/types';
import { InlineBlockRenderer } from './InlineBlockRenderer';

export interface BlockEditorPaneProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly document: SyDocument;
  readonly notebook: SyNotebook | undefined;
  readonly index: WorkspaceBlockIndex;
  readonly allDocuments: readonly SyDocument[];
  readonly selectedBlockId: string | null;
  readonly highlightedBlockId: string | null;
  readonly showBlockIds: boolean;
  readonly onToggleShowBlockIds: () => void;
  readonly onSelectBlock: (blockId: string) => void;
  readonly onUpdateDocTitle: (docId: string, title: string) => void;
  readonly onUpdateBlock: (
    docId: string,
    blockId: string,
    patch: Partial<Omit<SyBlock, 'id'>>,
  ) => void;
  readonly onAddBlock: (docId: string, type: SyBlockType, afterBlockId?: string) => void;
  readonly onDeleteBlock: (docId: string, blockId: string) => void;
  readonly onMoveBlock: (docId: string, blockId: string, direction: 'up' | 'down') => void;
  readonly onToggleFlashcard: (docId: string, blockId: string) => void;
  readonly onJumpToTarget: (docId: string, blockId?: string) => void;
  readonly onTagClick: (tag: string) => void;
}

const CALLOUT_STYLES: Record<CalloutTone, { border: string; bg: string; label: string }> = {
  info: { border: 'var(--sy-blue)', bg: 'var(--sy-blue-soft)', label: 'INFO' },
  tip: { border: 'var(--sy-emerald)', bg: 'var(--sy-emerald-soft)', label: 'TIP' },
  warn: { border: 'var(--sy-amber)', bg: 'var(--sy-amber-soft)', label: 'WARN' },
  note: { border: 'var(--sy-violet)', bg: 'var(--sy-violet-soft)', label: 'NOTE' },
};

export function BlockEditorPane({
  copy,
  locale,
  document: doc,
  notebook,
  index,
  allDocuments,
  selectedBlockId,
  highlightedBlockId,
  showBlockIds,
  onToggleShowBlockIds,
  onSelectBlock,
  onUpdateDocTitle,
  onUpdateBlock,
  onAddBlock,
  onDeleteBlock,
  onMoveBlock,
  onToggleFlashcard,
  onJumpToTarget,
  onTagClick,
}: BlockEditorPaneProps) {
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setEditingBlockId(null);
  }, [doc.id]);

  const docTags = collectDocumentTags(doc);

  const handleCopyRef = (block: SyBlock) => {
    const anchor = block.content.replace(/["\n]/g, ' ').trim().slice(0, 24) || block.id;
    const refSyntax = `((${block.id} "${anchor}"))`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(refSyntax).catch(() => undefined);
    }
    setCopiedId(block.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === block.id ? null : prev));
    }, 1500);
  };

  const insertLinkIntoBlock = (block: SyBlock, syntax: string) => {
    const sep = block.content && !block.content.endsWith(' ') ? ' ' : '';
    onUpdateBlock(doc.id, block.id, { content: `${block.content}${sep}${syntax}` });
  };

  return (
    <main
      className="flex-1 min-w-0 flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--sy-bg)' }}
    >
      {/* Document Header Bar */}
      <div
        className="px-6 py-4 border-b shrink-0"
        style={{
          backgroundColor: 'var(--sy-surface)',
          borderColor: 'var(--sy-border)',
        }}
      >
        <div className="max-w-3xl mx-auto space-y-2.5">
          {/* Breadcrumb + ID + Toggle Block IDs */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs">
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  color: 'var(--sy-text-secondary)',
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: notebook?.color ?? '#d23f31' }}
                />
                <span>{locale === 'zh' ? notebook?.nameZh : notebook?.name}</span>
              </span>
              <span
                className="font-mono text-[11px] px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  color: 'var(--sy-muted)',
                }}
              >
                {doc.id}
              </span>
            </div>

            <button
              type="button"
              onClick={onToggleShowBlockIds}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono border cursor-pointer"
              style={{
                backgroundColor: showBlockIds ? 'var(--sy-accent-soft)' : 'var(--sy-surface-subtle)',
                borderColor: showBlockIds ? 'var(--sy-accent)' : 'var(--sy-border)',
                color: showBlockIds ? 'var(--sy-accent)' : 'var(--sy-muted)',
              }}
            >
              <Hash size={11} />
              <span>{locale === 'zh' ? '块 ID' : 'Block IDs'}</span>
            </button>
          </div>

          {/* Editable Document Title */}
          <div className="flex items-center gap-2">
            <span className="text-2xl select-none">{doc.icon}</span>
            <input
              type="text"
              aria-label="Document Title"
              value={doc.title}
              onChange={(e) => onUpdateDocTitle(doc.id, e.target.value)}
              className="w-full text-xl font-bold tracking-tight bg-transparent outline-none"
              style={{ color: 'var(--sy-text)' }}
            />
          </div>

          {/* Tags + Add Typed Block Toolbar */}
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {docTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onTagClick(tag)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--sy-blue-soft)',
                    color: 'var(--sy-blue)',
                  }}
                >
                  #{tag}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {BLOCK_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onAddBlock(doc.id, opt.value, selectedBlockId ?? undefined)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--sy-surface-subtle)',
                    borderColor: 'var(--sy-border)',
                    color: 'var(--sy-text-secondary)',
                  }}
                  title={`${copy.addBlock}: ${locale === 'zh' ? opt.labelZh : opt.labelEn}`}
                >
                  <Plus size={11} />
                  <span>{locale === 'zh' ? opt.labelZh : opt.labelEn}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Block Outliner Canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div
          className="max-w-3xl mx-auto rounded-xl border p-4 sm:p-6 space-y-2.5 shadow-xs"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          {doc.blocks.map((block, idx) => {
            const isSelected = block.id === selectedBlockId;
            const isHighlighted = block.id === highlightedBlockId;
            const isEditing = block.id === editingBlockId;
            const calloutStyle = CALLOUT_STYLES[block.calloutTone ?? 'info'];

            return (
              <div
                key={block.id}
                data-block-id={block.id}
                onClick={() => onSelectBlock(block.id)}
                className={`group relative rounded-lg border transition-all ${
                  isHighlighted ? 'sy-block-highlight' : ''
                }`}
                style={{
                  marginLeft: `${block.indent * 22}px`,
                  borderColor: isSelected ? 'var(--sy-accent-ring)' : 'transparent',
                  backgroundColor: isSelected ? 'var(--sy-surface-subtle)' : 'transparent',
                }}
              >
                {/* Block Action Strip */}
                <div className="flex items-center justify-between gap-2 px-2.5 pt-1.5 pb-1">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <select
                      aria-label={`Block type ${block.id}`}
                      value={block.type}
                      onChange={(e) =>
                        onUpdateBlock(doc.id, block.id, {
                          type: e.target.value as SyBlockType,
                        })
                      }
                      className="text-[11px] font-medium px-1.5 py-0.5 rounded border cursor-pointer outline-none"
                      style={{
                        backgroundColor: 'var(--sy-surface)',
                        borderColor: 'var(--sy-border)',
                        color: 'var(--sy-text-secondary)',
                      }}
                    >
                      {BLOCK_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {locale === 'zh' ? opt.labelZh : opt.labelEn}
                        </option>
                      ))}
                    </select>

                    {block.type === 'heading' && (
                      <select
                        aria-label={`Heading level ${block.id}`}
                        value={block.headingLevel ?? 2}
                        onChange={(e) =>
                          onUpdateBlock(doc.id, block.id, {
                            headingLevel: Number(e.target.value) as 1 | 2 | 3,
                          })
                        }
                        className="text-[11px] font-mono px-1 py-0.5 rounded border outline-none"
                        style={{
                          backgroundColor: 'var(--sy-surface)',
                          borderColor: 'var(--sy-border)',
                          color: 'var(--sy-text-secondary)',
                        }}
                      >
                        <option value={1}>H1</option>
                        <option value={2}>H2</option>
                        <option value={3}>H3</option>
                      </select>
                    )}

                    {block.type === 'callout' && (
                      <select
                        aria-label={`Callout tone ${block.id}`}
                        value={block.calloutTone ?? 'info'}
                        onChange={(e) =>
                          onUpdateBlock(doc.id, block.id, {
                            calloutTone: e.target.value as CalloutTone,
                          })
                        }
                        className="text-[11px] font-mono px-1 py-0.5 rounded border outline-none"
                        style={{
                          backgroundColor: 'var(--sy-surface)',
                          borderColor: 'var(--sy-border)',
                          color: 'var(--sy-text-secondary)',
                        }}
                      >
                        <option value="info">INFO</option>
                        <option value="tip">TIP</option>
                        <option value="warn">WARN</option>
                        <option value="note">NOTE</option>
                      </select>
                    )}

                    {showBlockIds && (
                      <span
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded select-all"
                        style={{
                          backgroundColor: 'var(--sy-surface)',
                          color: 'var(--sy-muted)',
                        }}
                      >
                        {block.id}
                      </span>
                    )}

                    {block.flashcard?.enabled && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'var(--sy-amber-soft)',
                          color: 'var(--sy-amber)',
                        }}
                      >
                        <Layers size={10} />
                        <span>{locale === 'zh' ? '闪卡' : 'Card'}</span>
                      </span>
                    )}
                  </div>

                  {/* Block Controls */}
                  <div
                    className={`flex items-center gap-0.5 transition-opacity ${
                      isSelected || isEditing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingBlockId(isEditing ? null : block.id);
                      }}
                      className="p-1 rounded hover:opacity-80 cursor-pointer"
                      style={{
                        color: isEditing ? 'var(--sy-accent)' : 'var(--sy-muted)',
                      }}
                      title={isEditing ? 'Done editing' : 'Edit block'}
                      aria-label={`Edit block ${block.id}`}
                    >
                      <Edit3 size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyRef(block);
                      }}
                      className="p-1 rounded hover:opacity-80 cursor-pointer"
                      style={{ color: copiedId === block.id ? 'var(--sy-emerald)' : 'var(--sy-muted)' }}
                      title={copiedId === block.id ? copy.copied : copy.copyBlockRef}
                      aria-label={`Copy block reference ${block.id}`}
                    >
                      {copiedId === block.id ? <Check size={12} /> : <Copy size={12} />}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFlashcard(doc.id, block.id);
                      }}
                      className="p-1 rounded hover:opacity-80 cursor-pointer"
                      style={{
                        color: block.flashcard?.enabled ? 'var(--sy-amber)' : 'var(--sy-muted)',
                      }}
                      title={copy.toggleFlashcard}
                      aria-label={`Toggle flashcard ${block.id}`}
                    >
                      <Layers size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateBlock(doc.id, block.id, {
                          indent: Math.max(0, block.indent - 1),
                        });
                      }}
                      disabled={block.indent === 0}
                      className="p-1 rounded disabled:opacity-30 cursor-pointer"
                      style={{ color: 'var(--sy-muted)' }}
                      title={copy.outdentBlock}
                      aria-label={`Outdent block ${block.id}`}
                    >
                      <IndentDecrease size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateBlock(doc.id, block.id, {
                          indent: Math.min(3, block.indent + 1),
                        });
                      }}
                      disabled={block.indent >= 3}
                      className="p-1 rounded disabled:opacity-30 cursor-pointer"
                      style={{ color: 'var(--sy-muted)' }}
                      title={copy.indentBlock}
                      aria-label={`Indent block ${block.id}`}
                    >
                      <IndentIncrease size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveBlock(doc.id, block.id, 'up');
                      }}
                      disabled={idx === 0}
                      className="p-1 rounded disabled:opacity-30 cursor-pointer"
                      style={{ color: 'var(--sy-muted)' }}
                      title={copy.moveUp}
                      aria-label={`Move block up ${block.id}`}
                    >
                      <ArrowUp size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveBlock(doc.id, block.id, 'down');
                      }}
                      disabled={idx === doc.blocks.length - 1}
                      className="p-1 rounded disabled:opacity-30 cursor-pointer"
                      style={{ color: 'var(--sy-muted)' }}
                      title={copy.moveDown}
                      aria-label={`Move block down ${block.id}`}
                    >
                      <ArrowDown size={12} />
                    </button>

                    {doc.blocks.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBlock(doc.id, block.id);
                        }}
                        className="p-1 rounded hover:text-red-500 cursor-pointer"
                        style={{ color: 'var(--sy-muted)' }}
                        title={copy.deleteBlock}
                        aria-label={`Delete block ${block.id}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Block Body: Edit mode vs Rich Interactive Render */}
                <div className="px-3 pb-2.5">
                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        aria-label={`Block content ${block.id}`}
                        value={block.content}
                        onChange={(e) =>
                          onUpdateBlock(doc.id, block.id, { content: e.target.value })
                        }
                        rows={block.type === 'code' || block.type === 'math' ? 4 : 3}
                        className={`w-full p-2.5 rounded-lg border text-sm outline-none resize-y ${
                          block.type === 'code' || block.type === 'math' ? 'font-mono text-xs' : ''
                        }`}
                        style={{
                          backgroundColor: 'var(--sy-surface)',
                          borderColor: 'var(--sy-accent)',
                          color: 'var(--sy-text)',
                        }}
                        autoFocus
                      />
                      {/* Quick insert wiki-link helper */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px]" style={{ color: 'var(--sy-muted)' }}>
                            {locale === 'zh' ? '快速插入双链：' : 'Quick link:'}
                          </span>
                          {allDocuments
                            .filter((d) => d.id !== doc.id)
                            .slice(0, 3)
                            .map((other) => (
                              <button
                                key={other.id}
                                type="button"
                                onClick={() =>
                                  insertLinkIntoBlock(block, `[[${other.title}]]`)
                                }
                                className="px-1.5 py-0.5 rounded text-[11px] border cursor-pointer truncate max-w-44"
                                style={{
                                  backgroundColor: 'var(--sy-surface)',
                                  borderColor: 'var(--sy-border)',
                                  color: 'var(--sy-emerald)',
                                }}
                              >
                                + [[{other.title.split('·')[0]?.trim()}]]
                              </button>
                            ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingBlockId(null)}
                          className="px-2.5 py-1 rounded text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--sy-accent)' }}
                        >
                          {locale === 'zh' ? '完成' : 'Done'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      onDoubleClick={() => setEditingBlockId(block.id)}
                      className="cursor-text"
                    >
                      {block.type === 'heading' && (
                        <div
                          className={
                            block.headingLevel === 1
                              ? 'text-xl font-bold tracking-tight pt-1'
                              : block.headingLevel === 3
                                ? 'text-sm font-semibold pt-0.5'
                                : 'text-base font-bold tracking-tight pt-1 pb-0.5 border-b'
                          }
                          style={{
                            borderColor:
                              block.headingLevel === 2 ? 'var(--sy-border)' : 'transparent',
                          }}
                        >
                          <InlineBlockRenderer
                            content={block.content}
                            index={index}
                            onJumpToTarget={onJumpToTarget}
                            onTagClick={onTagClick}
                          />
                        </div>
                      )}

                      {block.type === 'paragraph' && (
                        <div className="text-sm leading-relaxed">
                          <InlineBlockRenderer
                            content={block.content}
                            index={index}
                            onJumpToTarget={onJumpToTarget}
                            onTagClick={onTagClick}
                          />
                        </div>
                      )}

                      {block.type === 'todo' && (
                        <div className="flex items-start gap-2 text-sm">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateBlock(doc.id, block.id, { checked: !block.checked });
                            }}
                            className="mt-0.5 shrink-0 cursor-pointer"
                            style={{
                              color: block.checked ? 'var(--sy-emerald)' : 'var(--sy-muted)',
                            }}
                            aria-label={block.checked ? 'Mark incomplete' : 'Mark complete'}
                          >
                            {block.checked ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                          <div
                            className={block.checked ? 'line-through opacity-65' : ''}
                          >
                            <InlineBlockRenderer
                              content={block.content}
                              index={index}
                              onJumpToTarget={onJumpToTarget}
                              onTagClick={onTagClick}
                            />
                          </div>
                        </div>
                      )}

                      {block.type === 'callout' && (
                        <div
                          className="rounded-lg px-3.5 py-2.5 border-l-4 text-sm"
                          style={{
                            borderLeftColor: calloutStyle.border,
                            backgroundColor: calloutStyle.bg,
                          }}
                        >
                          <div
                            className="text-[10px] font-bold tracking-wider mb-1"
                            style={{ color: calloutStyle.border }}
                          >
                            {calloutStyle.label}
                          </div>
                          <InlineBlockRenderer
                            content={block.content}
                            index={index}
                            onJumpToTarget={onJumpToTarget}
                            onTagClick={onTagClick}
                          />
                        </div>
                      )}

                      {block.type === 'quote' && (
                        <blockquote
                          className="m-0 pl-3.5 py-1 border-l-3 text-sm italic"
                          style={{
                            borderLeftColor: 'var(--sy-accent)',
                            color: 'var(--sy-text-secondary)',
                          }}
                        >
                          <InlineBlockRenderer
                            content={block.content}
                            index={index}
                            onJumpToTarget={onJumpToTarget}
                            onTagClick={onTagClick}
                          />
                        </blockquote>
                      )}

                      {block.type === 'code' && (
                        <div
                          className="rounded-lg overflow-hidden border"
                          style={{
                            backgroundColor: 'var(--sy-code-bg)',
                            borderColor: 'var(--sy-border)',
                          }}
                        >
                          <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-700/60">
                            {block.codeLang || 'code'}
                          </div>
                          <pre
                            className="m-0 p-3 text-xs font-mono overflow-x-auto leading-relaxed"
                            style={{ color: 'var(--sy-code-text)' }}
                          >
                            <code>{block.content}</code>
                          </pre>
                        </div>
                      )}

                      {block.type === 'math' && (
                        <div
                          className="rounded-lg px-4 py-3 border text-center font-mono text-sm overflow-x-auto"
                          style={{
                            backgroundColor: 'var(--sy-surface-subtle)',
                            borderColor: 'var(--sy-border)',
                            color: 'var(--sy-accent)',
                          }}
                        >
                          {block.content}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Bottom Quick Add Block */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onAddBlock(doc.id, 'paragraph')}
              className="w-full py-2 rounded-lg border border-dashed text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors hover:opacity-90"
              style={{
                borderColor: 'var(--sy-border-strong)',
                color: 'var(--sy-muted)',
              }}
            >
              <Plus size={13} />
              <span>{copy.addBlock}</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
