import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiSynthesizerDrawer } from '@/components/AiSynthesizerDrawer';
import { BlockEditorPane } from '@/components/BlockEditorPane';
import { ExportImportView } from '@/components/ExportImportView';
import { FlashcardsView } from '@/components/FlashcardsView';
import { InspectorPane } from '@/components/InspectorPane';
import { KnowledgeGraphView } from '@/components/KnowledgeGraphView';
import { NotebookTreeSidebar } from '@/components/NotebookTreeSidebar';
import { QueryStudioView } from '@/components/QueryStudioView';
import { TopBar } from '@/components/TopBar';
import {
  buildBlockIndex,
  createBlock,
  extractDocumentRelations,
  extractInlineTags,
  generateBlockId,
} from '@/core/blocks';
import {
  collectFlashcardDeck,
  createFlashcardState,
  scheduleFlashcard,
} from '@/core/flashcards';
import { getUiCopy } from '@/core/i18n';
import { loadWorkspace, resetWorkspace, saveWorkspace } from '@/core/storage';
import {
  NOTEBOOK_COLORS,
  type FlashcardRating,
  type SurfaceTheme,
  type SyBlock,
  type SyBlockType,
  type SyDocument,
  type SyNavView,
  type SyNotebook,
  type SyWorkspace,
} from '@/core/types';
import {
  attachSiyuanNotesIntegrationProvider,
  buildNoteForIntegration,
} from '@/nimi/notes-provider';
import { attachPassiveNimiLifecycle, type RequireRuntimeFn } from '@/nimi/runtime';

export interface AppProps {
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

function detectSystemSurface(): SurfaceTheme {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function App({ requireRuntimeFn }: AppProps = {}) {
  const [workspace, setWorkspace] = useState<SyWorkspace>(() => loadWorkspace());
  const [activeView, setActiveView] = useState<SyNavView>('editor');
  const [activeDocId, setActiveDocId] = useState<string | null>(
    () => workspace.documents[0]?.id ?? null,
  );
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(
    () => workspace.documents[0]?.blocks[0]?.id ?? null,
  );
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  const [queryText, setQueryText] = useState('type:todo status:open');
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [systemSurface, setSystemSurface] = useState<SurfaceTheme>(() => detectSystemSurface());

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const aiAbortHandlersRef = useRef<Set<() => void>>(new Set());
  const registerAiAbortHandler = useCallback((abort: () => void) => {
    aiAbortHandlersRef.current.add(abort);
    return () => {
      aiAbortHandlersRef.current.delete(abort);
    };
  }, []);

  // Persist workspace to localStorage on every change
  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  // Follow OS prefers-color-scheme for `surface_tone: auto`
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemSurface(event.matches ? 'dark' : 'light');
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const effectiveSurface: SurfaceTheme = workspace.settings.followSystemTheme
    ? systemSurface
    : workspace.settings.surfaceTheme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = effectiveSurface;
      document.documentElement.lang = workspace.settings.locale === 'zh' ? 'zh-CN' : 'en';
    }
  }, [effectiveSurface, workspace.settings.locale]);

  // Passive Nimi lifecycle observer: never prompts on load; retains local vault on transient disconnect.
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      onAbortInFlightWork: () => {
        for (const abort of aiAbortHandlersRef.current) {
          abort();
        }
      },
    });
  }, []);

  // Passive cross-app integration provider (`io.github.nimiplatform.siyuan.notes.v1`)
  useEffect(() => {
    return attachSiyuanNotesIntegrationProvider({
      store: {
        readWorkspace: () => workspaceRef.current,
        createNote: (input) => {
          const created = buildNoteForIntegration(workspaceRef.current, input);
          workspaceRef.current = created.workspace;
          saveWorkspace(created.workspace);
          setWorkspace(created.workspace);
          return created;
        },
      },
    });
  }, []);

  const copy = useMemo(
    () => getUiCopy(workspace.settings.locale),
    [workspace.settings.locale],
  );
  const blockIndex = useMemo(() => buildBlockIndex(workspace), [workspace]);

  const activeDoc = useMemo(
    () =>
      (activeDocId ? blockIndex.docById.get(activeDocId) : undefined) ??
      workspace.documents[0] ??
      null,
    [activeDocId, blockIndex, workspace.documents],
  );

  const activeNotebook = activeDoc ? blockIndex.notebookById.get(activeDoc.notebookId) : undefined;

  const relations = useMemo(
    () =>
      activeDoc
        ? extractDocumentRelations(workspace, activeDoc.id, blockIndex)
        : { incoming: [], outgoing: [], outline: [] },
    [workspace, activeDoc, blockIndex],
  );

  const dueFlashcardsCount = useMemo(
    () => collectFlashcardDeck(workspace).due.length,
    [workspace],
  );

  const selectedBlock = useMemo(() => {
    if (!activeDoc) return null;
    return (
      activeDoc.blocks.find((b) => b.id === selectedBlockId) ?? activeDoc.blocks[0] ?? null
    );
  }, [activeDoc, selectedBlockId]);

  // Workspace mutation helpers
  const mutateDoc = useCallback(
    (docId: string, updater: (doc: SyDocument) => SyDocument) => {
      setWorkspace((prev) => ({
        ...prev,
        documents: prev.documents.map((doc) =>
          doc.id === docId ? updater(doc) : doc,
        ),
      }));
    },
    [],
  );

  const handleToggleLocale = () => {
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        locale: prev.settings.locale === 'zh' ? 'en' : 'zh',
      },
    }));
  };

  const handleToggleSurface = () => {
    const nextTheme: SurfaceTheme = effectiveSurface === 'dark' ? 'light' : 'dark';
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        followSystemTheme: false,
        surfaceTheme: nextTheme,
      },
    }));
  };

  const handleToggleShowBlockIds = () => {
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        showBlockIds: !prev.settings.showBlockIds,
      },
    }));
  };

  const handleSelectDoc = (docId: string) => {
    setActiveDocId(docId);
    const target = blockIndex.docById.get(docId);
    setSelectedBlockId(target?.blocks[0]?.id ?? null);
    setActiveView('editor');
  };

  const handleJumpToTarget = (docId: string, blockId?: string) => {
    setActiveDocId(docId);
    setActiveView('editor');
    const targetDoc = workspaceRef.current.documents.find((d) => d.id === docId);
    const resolvedBlockId =
      blockId && targetDoc?.blocks.some((b) => b.id === blockId)
        ? blockId
        : targetDoc?.blocks[0]?.id ?? null;
    setSelectedBlockId(resolvedBlockId);
    if (resolvedBlockId) {
      setHighlightedBlockId(resolvedBlockId);
      window.setTimeout(() => {
        setHighlightedBlockId((prev) => (prev === resolvedBlockId ? null : prev));
      }, 1500);
    }
  };

  const handleTagClick = (tag: string) => {
    setQueryText(`#${tag}`);
    setActiveView('query');
  };

  const handleToggleNotebook = (notebookId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      notebooks: prev.notebooks.map((nb) =>
        nb.id === notebookId ? { ...nb, collapsed: !nb.collapsed } : nb,
      ),
    }));
  };

  const handleCreateNotebook = (name: string) => {
    const color =
      NOTEBOOK_COLORS[workspace.notebooks.length % NOTEBOOK_COLORS.length]!;
    const newNb: SyNotebook = {
      id: `nb-${Date.now().toString(36)}`,
      name,
      nameZh: name,
      icon: '📒',
      color,
      description: '',
      collapsed: false,
      sortOrder: workspace.notebooks.length,
    };
    setWorkspace((prev) => ({
      ...prev,
      notebooks: [...prev.notebooks, newNb],
    }));
  };

  const handleCreateDocument = (notebookId: string, parentDocId: string | null = null) => {
    const now = new Date();
    const iso = now.toISOString();
    const firstBlock = createBlock({
      type: 'paragraph',
      content:
        workspace.settings.locale === 'zh'
          ? '在此记录新笔记，可使用 ((块ID "锚文本")) 或 [[文档标题]] 建立双链。'
          : 'Start writing here. Cite blocks with ((block-id "anchor")) or [[Note Title]].',
      now,
    });
    const newDoc: SyDocument = {
      id: generateBlockId(now),
      notebookId,
      parentDocId,
      title: workspace.settings.locale === 'zh' ? '未命名文档' : 'Untitled Note',
      icon: '📄',
      tags: [],
      blocks: [firstBlock],
      createdAt: iso,
      updatedAt: iso,
    };
    setWorkspace((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));
    setActiveDocId(newDoc.id);
    setSelectedBlockId(firstBlock.id);
    setActiveView('editor');
  };

  const handleDeleteDocument = (docId: string) => {
    if (workspace.documents.length <= 1) return;
    setWorkspace((prev) => {
      const remaining = prev.documents.filter((d) => d.id !== docId);
      if (activeDocId === docId) {
        setActiveDocId(remaining[0]?.id ?? null);
        setSelectedBlockId(remaining[0]?.blocks[0]?.id ?? null);
      }
      return { ...prev, documents: remaining };
    });
  };

  const handleUpdateDocTitle = (docId: string, title: string) => {
    mutateDoc(docId, (doc) => ({
      ...doc,
      title,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateBlock = (
    docId: string,
    blockId: string,
    patch: Partial<Omit<SyBlock, 'id'>>,
  ) => {
    const nowIso = new Date().toISOString();
    mutateDoc(docId, (doc) => ({
      ...doc,
      updatedAt: nowIso,
      blocks: doc.blocks.map((block) => {
        if (block.id !== blockId) return block;
        const nextContent = patch.content ?? block.content;
        const nextTags =
          patch.content !== undefined
            ? Array.from(new Set([...(patch.tags ?? block.tags), ...extractInlineTags(nextContent)]))
            : patch.tags ?? block.tags;
        return {
          ...block,
          ...patch,
          tags: nextTags,
          updatedAt: nowIso,
        };
      }),
    }));
  };

  const handleAddBlock = (docId: string, type: SyBlockType, afterBlockId?: string) => {
    const now = new Date();
    const defaultText: Record<SyBlockType, string> = {
      heading: workspace.settings.locale === 'zh' ? '新章节标题' : 'New Section',
      paragraph: '',
      callout: workspace.settings.locale === 'zh' ? '关键提示或总结…' : 'Key takeaway…',
      todo: workspace.settings.locale === 'zh' ? '待办事项' : 'Action item',
      code: '// code snippet',
      quote: workspace.settings.locale === 'zh' ? '引用摘录…' : 'Quote excerpt…',
      math: 'E = mc^2',
    };
    const newBlk = createBlock({
      type,
      content: defaultText[type],
      now,
    });
    mutateDoc(docId, (doc) => {
      const idx = afterBlockId
        ? doc.blocks.findIndex((b) => b.id === afterBlockId)
        : doc.blocks.length - 1;
      const insertAt = idx >= 0 ? idx + 1 : doc.blocks.length;
      const nextBlocks = [...doc.blocks];
      nextBlocks.splice(insertAt, 0, newBlk);
      return {
        ...doc,
        blocks: nextBlocks,
        updatedAt: now.toISOString(),
      };
    });
    setSelectedBlockId(newBlk.id);
  };

  const handleDeleteBlock = (docId: string, blockId: string) => {
    mutateDoc(docId, (doc) => {
      if (doc.blocks.length <= 1) return doc;
      const nextBlocks = doc.blocks.filter((b) => b.id !== blockId);
      if (selectedBlockId === blockId) {
        setSelectedBlockId(nextBlocks[0]?.id ?? null);
      }
      return {
        ...doc,
        blocks: nextBlocks,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleMoveBlock = (
    docId: string,
    blockId: string,
    direction: 'up' | 'down',
  ) => {
    mutateDoc(docId, (doc) => {
      const idx = doc.blocks.findIndex((b) => b.id === blockId);
      if (idx < 0) return doc;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= doc.blocks.length) return doc;
      const nextBlocks = [...doc.blocks];
      const [moved] = nextBlocks.splice(idx, 1);
      nextBlocks.splice(target, 0, moved!);
      return { ...doc, blocks: nextBlocks, updatedAt: new Date().toISOString() };
    });
  };

  const handleToggleFlashcard = (docId: string, blockId: string) => {
    mutateDoc(docId, (doc) => ({
      ...doc,
      updatedAt: new Date().toISOString(),
      blocks: doc.blocks.map((block) => {
        if (block.id !== blockId) return block;
        if (block.flashcard?.enabled) {
          return {
            ...block,
            flashcard: { ...block.flashcard, enabled: false },
          };
        }
        return {
          ...block,
          flashcard: createFlashcardState(
            `${doc.title.split('·')[0]?.trim()}: ${block.content.slice(0, 72)}`,
            block.content,
          ),
        };
      }),
    }));
  };

  const handleUpdateBlockAttr = (
    docId: string,
    blockId: string,
    key: string,
    value: string,
  ) => {
    mutateDoc(docId, (doc) => ({
      ...doc,
      updatedAt: new Date().toISOString(),
      blocks: doc.blocks.map((block) =>
        block.id === blockId
          ? { ...block, attrs: { ...block.attrs, [key]: value } }
          : block,
      ),
    }));
  };

  const handleUpdateFlashcardText = (
    docId: string,
    blockId: string,
    front: string,
    back: string,
  ) => {
    mutateDoc(docId, (doc) => ({
      ...doc,
      updatedAt: new Date().toISOString(),
      blocks: doc.blocks.map((block) =>
        block.id === blockId && block.flashcard
          ? { ...block, flashcard: { ...block.flashcard, front, back } }
          : block,
      ),
    }));
  };

  const handleRateFlashcard = (
    docId: string,
    blockId: string,
    rating: FlashcardRating,
  ) => {
    mutateDoc(docId, (doc) => ({
      ...doc,
      updatedAt: new Date().toISOString(),
      blocks: doc.blocks.map((block) =>
        block.id === blockId && block.flashcard
          ? { ...block, flashcard: scheduleFlashcard(block.flashcard, rating) }
          : block,
      ),
    }));
  };

  const handleInsertSynthesizedDoc = (newDoc: SyDocument) => {
    setWorkspace((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));
    setActiveDocId(newDoc.id);
    setSelectedBlockId(newDoc.blocks[0]?.id ?? null);
    setActiveView('editor');
    setAiDrawerOpen(false);
  };

  const handleImportWorkspace = (next: SyWorkspace) => {
    setWorkspace(next);
    setActiveDocId(next.documents[0]?.id ?? null);
    setSelectedBlockId(next.documents[0]?.blocks[0]?.id ?? null);
    setActiveView('editor');
  };

  const handleImportDocument = (doc: SyDocument) => {
    setWorkspace((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
    }));
    setActiveDocId(doc.id);
    setSelectedBlockId(doc.blocks[0]?.id ?? null);
    setActiveView('editor');
  };

  const handleResetWorkspace = () => {
    const fresh = resetWorkspace();
    setWorkspace(fresh);
    setActiveDocId(fresh.documents[0]?.id ?? null);
    setSelectedBlockId(fresh.documents[0]?.blocks[0]?.id ?? null);
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <TopBar
        copy={copy}
        locale={workspace.settings.locale}
        surfaceTheme={effectiveSurface}
        activeView={activeView}
        docCount={workspace.documents.length}
        dueFlashcardsCount={dueFlashcardsCount}
        onSelectView={setActiveView}
        onToggleLocale={handleToggleLocale}
        onToggleSurface={handleToggleSurface}
        onOpenAiDrawer={() => setAiDrawerOpen(true)}
      />

      {activeView === 'editor' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <NotebookTreeSidebar
            copy={copy}
            locale={workspace.settings.locale}
            notebooks={workspace.notebooks}
            documents={workspace.documents}
            activeDocId={activeDoc?.id ?? null}
            onSelectDoc={handleSelectDoc}
            onToggleNotebook={handleToggleNotebook}
            onCreateNotebook={handleCreateNotebook}
            onCreateDocument={handleCreateDocument}
            onDeleteDocument={handleDeleteDocument}
          />

          {activeDoc && (
            <BlockEditorPane
              copy={copy}
              locale={workspace.settings.locale}
              document={activeDoc}
              notebook={activeNotebook}
              index={blockIndex}
              allDocuments={workspace.documents}
              selectedBlockId={selectedBlock?.id ?? null}
              highlightedBlockId={highlightedBlockId}
              showBlockIds={workspace.settings.showBlockIds}
              onToggleShowBlockIds={handleToggleShowBlockIds}
              onSelectBlock={setSelectedBlockId}
              onUpdateDocTitle={handleUpdateDocTitle}
              onUpdateBlock={handleUpdateBlock}
              onAddBlock={handleAddBlock}
              onDeleteBlock={handleDeleteBlock}
              onMoveBlock={handleMoveBlock}
              onToggleFlashcard={handleToggleFlashcard}
              onJumpToTarget={handleJumpToTarget}
              onTagClick={handleTagClick}
            />
          )}

          {activeDoc && (
            <InspectorPane
              copy={copy}
              locale={workspace.settings.locale}
              relations={relations}
              activeDocId={activeDoc.id}
              selectedBlock={selectedBlock}
              onJumpToTarget={handleJumpToTarget}
              onFocusLocalBlock={(blockId) => handleJumpToTarget(activeDoc.id, blockId)}
              onUpdateBlockAttr={handleUpdateBlockAttr}
              onUpdateFlashcardText={handleUpdateFlashcardText}
              onToggleFlashcard={handleToggleFlashcard}
            />
          )}
        </div>
      )}

      {activeView === 'graph' && (
        <KnowledgeGraphView
          copy={copy}
          locale={workspace.settings.locale}
          workspace={workspace}
          activeDocId={activeDoc?.id ?? null}
          onOpenDocument={handleSelectDoc}
        />
      )}

      {activeView === 'flashcards' && (
        <FlashcardsView
          copy={copy}
          locale={workspace.settings.locale}
          workspace={workspace}
          onRateFlashcard={handleRateFlashcard}
          onJumpToTarget={handleJumpToTarget}
        />
      )}

      {activeView === 'query' && (
        <QueryStudioView
          copy={copy}
          locale={workspace.settings.locale}
          workspace={workspace}
          index={blockIndex}
          query={queryText}
          onChangeQuery={setQueryText}
          onJumpToTarget={handleJumpToTarget}
          onTagClick={handleTagClick}
        />
      )}

      {activeView === 'export' && (
        <ExportImportView
          copy={copy}
          locale={workspace.settings.locale}
          workspace={workspace}
          activeDoc={activeDoc}
          onImportWorkspace={handleImportWorkspace}
          onImportDocument={handleImportDocument}
          onResetWorkspace={handleResetWorkspace}
        />
      )}

      <AiSynthesizerDrawer
        open={aiDrawerOpen}
        copy={copy}
        locale={workspace.settings.locale}
        workspace={workspace}
        activeDoc={activeDoc}
        requireRuntimeFn={requireRuntimeFn}
        registerAbortHandler={registerAiAbortHandler}
        onClose={() => setAiDrawerOpen(false)}
        onInsertDocument={handleInsertSynthesizedDoc}
      />
    </div>
  );
}
