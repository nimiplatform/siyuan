import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SyDocument, SyNotebook } from '@/core/types';

export interface NotebookTreeSidebarProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly notebooks: readonly SyNotebook[];
  readonly documents: readonly SyDocument[];
  readonly activeDocId: string | null;
  readonly onSelectDoc: (docId: string) => void;
  readonly onToggleNotebook: (notebookId: string) => void;
  readonly onCreateNotebook: (name: string) => void;
  readonly onCreateDocument: (notebookId: string, parentDocId?: string | null) => void;
  readonly onDeleteDocument: (docId: string) => void;
}

export function NotebookTreeSidebar({
  copy,
  locale,
  notebooks,
  documents,
  activeDocId,
  onSelectDoc,
  onToggleNotebook,
  onCreateNotebook,
  onCreateDocument,
  onDeleteDocument,
}: NotebookTreeSidebarProps) {
  const [filter, setFilter] = useState('');
  const [addingNotebook, setAddingNotebook] = useState(false);
  const [newNbName, setNewNbName] = useState('');

  const needle = filter.trim().toLowerCase();

  const docsByNotebook = useMemo(() => {
    const map = new Map<string, SyDocument[]>();
    for (const nb of notebooks) map.set(nb.id, []);
    for (const doc of documents) {
      if (needle) {
        const hay = `${doc.title} ${doc.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      const list = map.get(doc.notebookId) ?? [];
      list.push(doc);
      map.set(doc.notebookId, list);
    }
    return map;
  }, [notebooks, documents, needle]);

  const handleSubmitNotebook = () => {
    const trimmed = newNbName.trim();
    if (!trimmed) return;
    onCreateNotebook(trimmed);
    setNewNbName('');
    setAddingNotebook(false);
  };

  return (
    <aside
      className="w-64 xl:w-72 border-r flex flex-col shrink-0 overflow-hidden"
      style={{
        backgroundColor: 'var(--sy-surface-subtle)',
        borderColor: 'var(--sy-border)',
      }}
    >
      {/* Header + new notebook button */}
      <div
        className="flex items-center justify-between px-3 py-2.5 border-b"
        style={{ borderColor: 'var(--sy-border)' }}
      >
        <span
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--sy-muted)' }}
        >
          {copy.notebooksHeader}
        </span>
        <button
          type="button"
          onClick={() => setAddingNotebook((prev) => !prev)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer transition-colors"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
            color: 'var(--sy-text-secondary)',
          }}
          title={copy.newNotebook}
        >
          <FolderPlus size={12} />
          <span>{locale === 'zh' ? '笔记本' : 'Book'}</span>
        </button>
      </div>

      {/* Inline New Notebook input */}
      {addingNotebook && (
        <div
          className="p-2.5 border-b flex gap-1.5"
          style={{
            borderColor: 'var(--sy-border)',
            backgroundColor: 'var(--sy-surface)',
          }}
        >
          <input
            type="text"
            value={newNbName}
            onChange={(e) => setNewNbName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmitNotebook();
              if (e.key === 'Escape') setAddingNotebook(false);
            }}
            placeholder={locale === 'zh' ? '输入笔记本名称…' : 'Notebook name…'}
            aria-label={copy.newNotebook}
            className="flex-1 min-w-0 px-2 py-1 rounded text-xs border outline-none"
            style={{
              backgroundColor: 'var(--sy-bg)',
              borderColor: 'var(--sy-border-strong)',
              color: 'var(--sy-text)',
            }}
            autoFocus
          />
          <button
            type="button"
            onClick={handleSubmitNotebook}
            className="px-2.5 py-1 rounded text-xs font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--sy-accent)' }}
          >
            {locale === 'zh' ? '创建' : 'Add'}
          </button>
        </div>
      )}

      {/* Search filter */}
      <div className="p-2.5 border-b" style={{ borderColor: 'var(--sy-border)' }}>
        <div
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          <Search size={13} style={{ color: 'var(--sy-muted)' }} />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={copy.searchDocs}
            aria-label={copy.searchDocs}
            className="w-full text-xs bg-transparent outline-none"
            style={{ color: 'var(--sy-text)' }}
          />
        </div>
      </div>

      {/* Notebook → Document Tree */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {notebooks.map((nb) => {
          const docs = docsByNotebook.get(nb.id) ?? [];
          const rootDocs = docs.filter(
            (d) => !d.parentDocId || !docs.some((p) => p.id === d.parentDocId),
          );
          const childrenByParent = new Map<string, SyDocument[]>();
          for (const d of docs) {
            if (d.parentDocId && docs.some((p) => p.id === d.parentDocId)) {
              const arr = childrenByParent.get(d.parentDocId) ?? [];
              arr.push(d);
              childrenByParent.set(d.parentDocId, arr);
            }
          }

          const isCollapsed = nb.collapsed && !needle;

          return (
            <div key={nb.id} className="space-y-0.5">
              {/* Notebook Row */}
              <div className="group flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-md hover:opacity-95">
                <button
                  type="button"
                  onClick={() => onToggleNotebook(nb.id)}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  {isCollapsed ? (
                    <ChevronRight size={13} style={{ color: 'var(--sy-muted)' }} />
                  ) : (
                    <ChevronDown size={13} style={{ color: 'var(--sy-muted)' }} />
                  )}
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: nb.color }}
                  />
                  <span className="text-xs font-semibold truncate">
                    {locale === 'zh' ? nb.nameZh : nb.name}
                  </span>
                  <span
                    className="text-[11px] tabular-nums shrink-0"
                    style={{ color: 'var(--sy-muted)' }}
                  >
                    ({docs.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onCreateDocument(nb.id, null)}
                  className="p-1 rounded opacity-70 hover:opacity-100 cursor-pointer"
                  style={{ color: 'var(--sy-text-secondary)' }}
                  title={`${copy.newDoc} (${locale === 'zh' ? nb.nameZh : nb.name})`}
                  aria-label={`New document in ${nb.name}`}
                >
                  <Plus size={13} />
                </button>
              </div>

              {/* Documents inside Notebook */}
              {!isCollapsed && (
                <div className="pl-2 space-y-0.5">
                  {rootDocs.map((doc) => (
                    <DocTreeItem
                      key={doc.id}
                      doc={doc}
                      depth={0}
                      activeDocId={activeDocId}
                      childrenByParent={childrenByParent}
                      canDelete={documents.length > 1}
                      onSelectDoc={onSelectDoc}
                      onDeleteDocument={onDeleteDocument}
                    />
                  ))}
                  {rootDocs.length === 0 && (
                    <div
                      className="pl-5 py-1 text-[11px] italic"
                      style={{ color: 'var(--sy-muted)' }}
                    >
                      {locale === 'zh' ? '无匹配文档' : 'No matching documents'}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function DocTreeItem({
  doc,
  depth,
  activeDocId,
  childrenByParent,
  canDelete,
  onSelectDoc,
  onDeleteDocument,
}: {
  readonly doc: SyDocument;
  readonly depth: number;
  readonly activeDocId: string | null;
  readonly childrenByParent: ReadonlyMap<string, SyDocument[]>;
  readonly canDelete: boolean;
  readonly onSelectDoc: (docId: string) => void;
  readonly onDeleteDocument: (docId: string) => void;
}) {
  const active = doc.id === activeDocId;
  const children = childrenByParent.get(doc.id) ?? [];

  return (
    <div>
      <div
        className="group flex items-center justify-between gap-1 pr-1 py-1 rounded-md transition-colors"
        style={{
          paddingLeft: `${8 + depth * 14}px`,
          backgroundColor: active ? 'var(--sy-surface)' : 'transparent',
          borderLeft: active ? '2px solid var(--sy-accent)' : '2px solid transparent',
        }}
      >
        <button
          type="button"
          onClick={() => onSelectDoc(doc.id)}
          className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
        >
          <span className="text-xs shrink-0">{doc.icon}</span>
          <span
            className="text-xs truncate"
            style={{
              color: active ? 'var(--sy-accent)' : 'var(--sy-text)',
              fontWeight: active ? 600 : 400,
            }}
          >
            {doc.title}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <span
            className="text-[10px] tabular-nums"
            style={{ color: 'var(--sy-muted)' }}
          >
            {doc.blocks.length}
          </span>
          {canDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteDocument(doc.id);
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-red-500 cursor-pointer transition-opacity"
              style={{ color: 'var(--sy-muted)' }}
              aria-label={`Delete ${doc.title}`}
              title="Delete document"
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      </div>

      {children.map((child) => (
        <DocTreeItem
          key={child.id}
          doc={child}
          depth={depth + 1}
          activeDocId={activeDocId}
          childrenByParent={childrenByParent}
          canDelete={canDelete}
          onSelectDoc={onSelectDoc}
          onDeleteDocument={onDeleteDocument}
        />
      ))}
    </div>
  );
}
