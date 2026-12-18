import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileSymlink,
  Layers,
  Link2,
  ListTree,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import type { DocumentRelations } from '@/core/blocks';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SyBlock } from '@/core/types';

export interface InspectorPaneProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly relations: DocumentRelations;
  readonly activeDocId: string;
  readonly selectedBlock: SyBlock | null;
  readonly onJumpToTarget: (docId: string, blockId?: string) => void;
  readonly onFocusLocalBlock: (blockId: string) => void;
  readonly onUpdateBlockAttr: (docId: string, blockId: string, key: string, value: string) => void;
  readonly onUpdateFlashcardText: (
    docId: string,
    blockId: string,
    front: string,
    back: string,
  ) => void;
  readonly onToggleFlashcard: (docId: string, blockId: string) => void;
}

type InspectorTab = 'backlinks' | 'outgoing' | 'outline' | 'attrs';

export function InspectorPane({
  copy,
  locale,
  relations,
  activeDocId,
  selectedBlock,
  onJumpToTarget,
  onFocusLocalBlock,
  onUpdateBlockAttr,
  onUpdateFlashcardText,
  onToggleFlashcard,
}: InspectorPaneProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('backlinks');
  const [newAttrKey, setNewAttrKey] = useState('');
  const [newAttrVal, setNewAttrVal] = useState('');

  const tabs: {
    readonly id: InspectorTab;
    readonly label: string;
    readonly count?: number;
    readonly icon: typeof ArrowDownLeft;
  }[] = [
    {
      id: 'backlinks',
      label: copy.tabBacklinks,
      count: relations.incoming.length,
      icon: ArrowDownLeft,
    },
    {
      id: 'outgoing',
      label: copy.tabOutgoing,
      count: relations.outgoing.length,
      icon: ArrowUpRight,
    },
    {
      id: 'outline',
      label: copy.tabOutline,
      count: relations.outline.length,
      icon: ListTree,
    },
    {
      id: 'attrs',
      label: copy.tabAttrs,
      icon: SlidersHorizontal,
    },
  ];

  const handleAddAttr = () => {
    if (!selectedBlock || !newAttrKey.trim()) return;
    onUpdateBlockAttr(activeDocId, selectedBlock.id, newAttrKey.trim(), newAttrVal.trim());
    setNewAttrKey('');
    setNewAttrVal('');
  };

  return (
    <aside
      className="w-72 xl:w-80 border-l hidden lg:flex flex-col shrink-0 overflow-hidden"
      style={{
        backgroundColor: 'var(--sy-surface)',
        borderColor: 'var(--sy-border)',
      }}
    >
      {/* Inspector Tabs */}
      <div
        className="grid grid-cols-4 border-b shrink-0"
        style={{ borderColor: 'var(--sy-border)' }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="flex flex-col items-center justify-center gap-0.5 py-2 px-1 text-[11px] font-medium border-b-2 transition-colors cursor-pointer"
              style={{
                borderBottomColor: active ? 'var(--sy-accent)' : 'transparent',
                color: active ? 'var(--sy-accent)' : 'var(--sy-muted)',
                backgroundColor: active ? 'var(--sy-accent-soft)' : 'transparent',
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Icon size={12} />
                {tab.count !== undefined && (
                  <span className="tabular-nums text-[10px] font-semibold">{tab.count}</span>
                )}
              </span>
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {activeTab === 'backlinks' && (
          <>
            {relations.incoming.length === 0 ? (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--sy-muted)' }}>
                {copy.noBacklinks}
              </p>
            ) : (
              relations.incoming.map((item, idx) => (
                <button
                  key={`${item.sourceBlockId}-${idx}`}
                  type="button"
                  onClick={() => onJumpToTarget(item.sourceDocId, item.sourceBlockId)}
                  className="w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer space-y-1"
                  style={{
                    backgroundColor: 'var(--sy-surface-subtle)',
                    borderColor: 'var(--sy-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.sourceNotebookColor }}
                      />
                      <span className="truncate">{item.sourceDocTitle}</span>
                    </span>
                    <span
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0"
                      style={{
                        backgroundColor:
                          item.kind === 'block-ref'
                            ? 'var(--sy-accent-soft)'
                            : 'var(--sy-emerald-soft)',
                        color:
                          item.kind === 'block-ref'
                            ? 'var(--sy-accent)'
                            : 'var(--sy-emerald)',
                      }}
                    >
                      {item.kind === 'block-ref' ? '(())' : '[[]]'}
                    </span>
                  </div>
                  <p
                    className="text-xs leading-snug line-clamp-3 m-0"
                    style={{ color: 'var(--sy-text-secondary)' }}
                  >
                    {item.sourceContent}
                  </p>
                </button>
              ))
            )}
          </>
        )}

        {activeTab === 'outgoing' && (
          <>
            {relations.outgoing.length === 0 ? (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--sy-muted)' }}>
                {copy.noOutgoing}
              </p>
            ) : (
              relations.outgoing.map((item, idx) => (
                <button
                  key={`${item.sourceBlockId}-${item.raw}-${idx}`}
                  type="button"
                  disabled={!item.resolved || !item.targetDocId}
                  onClick={() => {
                    if (item.targetDocId) {
                      onJumpToTarget(item.targetDocId, item.targetBlockId ?? undefined);
                    }
                  }}
                  className="w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-60 space-y-1"
                  style={{
                    backgroundColor: 'var(--sy-surface-subtle)',
                    borderColor: 'var(--sy-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className="inline-flex items-center gap-1 text-xs font-semibold truncate"
                      style={{
                        color:
                          item.kind === 'block-ref'
                            ? 'var(--sy-accent)'
                            : 'var(--sy-emerald)',
                      }}
                    >
                      {item.kind === 'block-ref' ? (
                        <FileSymlink size={12} />
                      ) : (
                        <Link2 size={12} />
                      )}
                      <span className="truncate">{item.anchor}</span>
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded shrink-0"
                      style={{
                        backgroundColor: item.resolved
                          ? 'var(--sy-surface)'
                          : 'var(--sy-amber-soft)',
                        color: item.resolved ? 'var(--sy-muted)' : 'var(--sy-amber)',
                      }}
                    >
                      {item.resolved ? 'OK' : locale === 'zh' ? '未解析' : 'Missing'}
                    </span>
                  </div>
                  {item.targetDocTitle && (
                    <div className="text-[11px] font-medium truncate">{item.targetDocTitle}</div>
                  )}
                  {item.targetSnippet && (
                    <p
                      className="text-xs line-clamp-2 m-0"
                      style={{ color: 'var(--sy-text-secondary)' }}
                    >
                      {item.targetSnippet}
                    </p>
                  )}
                </button>
              ))
            )}
          </>
        )}

        {activeTab === 'outline' && (
          <>
            {relations.outline.length === 0 ? (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--sy-muted)' }}>
                {copy.noOutline}
              </p>
            ) : (
              <div className="space-y-1">
                {relations.outline.map((item) => (
                  <button
                    key={item.blockId}
                    type="button"
                    onClick={() => onFocusLocalBlock(item.blockId)}
                    className="w-full text-left px-2 py-1.5 rounded-md text-xs hover:opacity-85 cursor-pointer flex items-center gap-1.5"
                    style={{
                      paddingLeft: `${(item.level - 1) * 12 + 8}px`,
                      backgroundColor: 'var(--sy-surface-subtle)',
                      color: 'var(--sy-text)',
                    }}
                  >
                    <span
                      className="font-mono text-[10px] font-semibold shrink-0"
                      style={{ color: 'var(--sy-accent)' }}
                    >
                      H{item.level}
                    </span>
                    <span className="truncate">{item.text}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'attrs' && (
          <div className="space-y-4">
            {selectedBlock ? (
              <>
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--sy-muted)' }}>
                    SiYuan Block ID
                  </div>
                  <div
                    className="font-mono text-xs px-2.5 py-1.5 rounded border select-all"
                    style={{
                      backgroundColor: 'var(--sy-surface-subtle)',
                      borderColor: 'var(--sy-border)',
                    }}
                  >
                    {selectedBlock.id}
                  </div>
                </div>

                {/* Custom Block Attributes */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--sy-muted)' }}>
                    {locale === 'zh' ? '块属性 (IAL)' : 'Block Attributes (IAL)'}
                  </div>
                  {Object.entries(selectedBlock.attrs).length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--sy-muted)' }}>
                      {locale === 'zh' ? '暂无自定义属性' : 'No custom attributes yet'}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {Object.entries(selectedBlock.attrs).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded border text-xs"
                          style={{
                            backgroundColor: 'var(--sy-surface-subtle)',
                            borderColor: 'var(--sy-border)',
                          }}
                        >
                          <span className="font-mono font-semibold">{k}</span>
                          <span className="truncate" style={{ color: 'var(--sy-text-secondary)' }}>
                            {v}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-1 pt-1">
                    <input
                      type="text"
                      value={newAttrKey}
                      onChange={(e) => setNewAttrKey(e.target.value)}
                      placeholder="key"
                      aria-label="Attribute key"
                      className="w-24 px-2 py-1 rounded text-xs border outline-none font-mono"
                      style={{
                        backgroundColor: 'var(--sy-bg)',
                        borderColor: 'var(--sy-border)',
                      }}
                    />
                    <input
                      type="text"
                      value={newAttrVal}
                      onChange={(e) => setNewAttrVal(e.target.value)}
                      placeholder="value"
                      aria-label="Attribute value"
                      className="flex-1 min-w-0 px-2 py-1 rounded text-xs border outline-none"
                      style={{
                        backgroundColor: 'var(--sy-bg)',
                        borderColor: 'var(--sy-border)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleAddAttr}
                      className="p-1.5 rounded text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--sy-accent)' }}
                      aria-label="Add attribute"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>

                {/* Flashcard Settings for Block */}
                <div
                  className="pt-3 border-t space-y-2"
                  style={{ borderColor: 'var(--sy-border)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <Layers size={13} style={{ color: 'var(--sy-amber)' }} />
                      <span>{locale === 'zh' ? 'Riff 闪卡配置' : 'Riff Flashcard'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleFlashcard(activeDocId, selectedBlock.id)}
                      className="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer"
                      style={{
                        backgroundColor: selectedBlock.flashcard?.enabled
                          ? 'var(--sy-amber-soft)'
                          : 'var(--sy-surface-subtle)',
                        borderColor: 'var(--sy-border)',
                        color: selectedBlock.flashcard?.enabled
                          ? 'var(--sy-amber)'
                          : 'var(--sy-text-secondary)',
                      }}
                    >
                      {selectedBlock.flashcard?.enabled
                        ? locale === 'zh'
                          ? '已启用'
                          : 'Enabled'
                        : locale === 'zh'
                          ? '制卡'
                          : 'Enable'}
                    </button>
                  </div>

                  {selectedBlock.flashcard?.enabled && (
                    <div className="space-y-2">
                      <label className="block space-y-1">
                        <span className="text-[11px]" style={{ color: 'var(--sy-muted)' }}>
                          {locale === 'zh' ? '正面问题 (Front)' : 'Front Prompt'}
                        </span>
                        <textarea
                          rows={2}
                          value={selectedBlock.flashcard.front}
                          onChange={(e) =>
                            onUpdateFlashcardText(
                              activeDocId,
                              selectedBlock.id,
                              e.target.value,
                              selectedBlock.flashcard?.back ?? selectedBlock.content,
                            )
                          }
                          className="w-full p-2 rounded border text-xs outline-none resize-none"
                          style={{
                            backgroundColor: 'var(--sy-bg)',
                            borderColor: 'var(--sy-border)',
                          }}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]" style={{ color: 'var(--sy-muted)' }}>
                          {locale === 'zh' ? '背面答案 (Back)' : 'Back Answer'}
                        </span>
                        <textarea
                          rows={3}
                          value={selectedBlock.flashcard.back}
                          onChange={(e) =>
                            onUpdateFlashcardText(
                              activeDocId,
                              selectedBlock.id,
                              selectedBlock.flashcard?.front ?? '',
                              e.target.value,
                            )
                          }
                          className="w-full p-2 rounded border text-xs outline-none resize-none"
                          style={{
                            backgroundColor: 'var(--sy-bg)',
                            borderColor: 'var(--sy-border)',
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs" style={{ color: 'var(--sy-muted)' }}>
                {locale === 'zh'
                  ? '点击编辑器中的任意内容块查看属性。'
                  : 'Select a block in the editor to inspect attributes.'}
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
