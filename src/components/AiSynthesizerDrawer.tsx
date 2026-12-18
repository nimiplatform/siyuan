import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Layers,
  Link2,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { extractBlockReferences, extractWikiLinks } from '@/core/blocks';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SyDocument, SyWorkspace } from '@/core/types';
import {
  SLOT_KNOWLEDGE_SYNTHESIZER,
  streamKnowledgeSynthesizerTurn,
  type RequireRuntimeFn,
} from '@/nimi/runtime';
import {
  buildExtractFlashcardsMessages,
  buildSynthesizeNoteMessages,
  createDocumentFromSynthesizedNote,
  parseSynthesizedNote,
  SAMPLE_FLASHCARD_PROMPTS,
  SAMPLE_NOTE_PROMPTS,
  type SynthesizedNoteDraft,
  type SynthesizerMode,
} from '@/nimi/synthesizer';

export interface AiSynthesizerDrawerProps {
  readonly open: boolean;
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly workspace: SyWorkspace;
  readonly activeDoc: SyDocument | null;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly registerAbortHandler?: (abort: () => void) => () => void;
  readonly onClose: () => void;
  readonly onInsertDocument: (doc: SyDocument) => void;
}

/**
 * On-demand AI Knowledge Synthesizer Drawer.
 * Mounts `<nimi-model-pill slot-id="knowledge_synthesizer">` ONLY while this drawer is open.
 */
export function AiSynthesizerDrawer({
  open,
  copy,
  locale,
  workspace,
  activeDoc,
  requireRuntimeFn,
  registerAbortHandler,
  onClose,
  onInsertDocument,
}: AiSynthesizerDrawerProps) {
  const [mode, setMode] = useState<SynthesizerMode>('synthesize-note');
  const [targetNotebookId, setTargetNotebookId] = useState<string>(
    activeDoc?.notebookId ?? workspace.notebooks[0]?.id ?? 'nb-pkm',
  );
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [draft, setDraft] = useState<SynthesizedNoteDraft | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (activeDoc?.notebookId) {
      setTargetNotebookId(activeDoc.notebookId);
    }
  }, [activeDoc?.notebookId]);

  useEffect(() => {
    if (!registerAbortHandler) return undefined;
    return registerAbortHandler(() => {
      abortRef.current?.abort();
      abortRef.current = null;
      setStreaming(false);
    });
  }, [registerAbortHandler]);

  const draftLinkStats = useMemo(() => {
    if (!draft) return { blockRefs: 0, wikiLinks: 0 };
    let blockRefs = 0;
    let wikiLinks = 0;
    for (const blk of draft.blocks) {
      blockRefs += extractBlockReferences(blk.content).length;
      wikiLinks += extractWikiLinks(blk.content).length;
    }
    return { blockRefs, wikiLinks };
  }, [draft]);

  if (!open) return null;

  const handleLoadSample = () => {
    setErrorText(null);
    setPrompt(
      mode === 'synthesize-note'
        ? SAMPLE_NOTE_PROMPTS[locale]
        : SAMPLE_FLASHCARD_PROMPTS[locale],
    );
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (mode === 'synthesize-note' && !trimmed) {
      setErrorText(
        locale === 'zh'
          ? '请先输入主题描述，或点击「填入示例提示词」。'
          : 'Please enter a synthesis prompt or click "Load Sample Prompt".',
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setErrorText(null);
    setDraft(null);
    setStreamPreview('');

    const messages =
      mode === 'extract-flashcards' && activeDoc
        ? buildExtractFlashcardsMessages(activeDoc, trimmed, workspace)
        : buildSynthesizeNoteMessages(
            trimmed || SAMPLE_NOTE_PROMPTS[locale],
            workspace,
            targetNotebookId,
          );

    const res = await streamKnowledgeSynthesizerTurn({
      feature: 'AI Knowledge Synthesizer',
      messages,
      signal: controller.signal,
      onDelta: (_chunk, fullText) => {
        setStreamPreview(fullText);
      },
      requireRuntimeFn,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setStreaming(false);

    if (res.status === 'connection-required') {
      // Nimi Center handles connection / slot configuration guidance cleanly.
      return;
    }
    if (res.status === 'canceled') {
      return;
    }
    if (res.status === 'failed') {
      setErrorText(res.message);
      return;
    }

    const parsed = parseSynthesizedNote(res.text, workspace, {
      fallbackNotebookId: targetNotebookId,
      activeDoc,
    });
    if (!parsed.valid || !parsed.draft) {
      setErrorText(parsed.errorSummary ?? 'Unable to parse synthesized note.');
      return;
    }

    setDraft(parsed.draft);
  };

  const handleSaveNote = () => {
    if (!draft) return;
    const newDoc = createDocumentFromSynthesizedNote(draft, {
      targetNotebookId,
    });
    onInsertDocument(newDoc);
    setDraft(null);
    setStreamPreview('');
    setErrorText(null);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      style={{ backgroundColor: 'rgba(15, 17, 22, 0.36)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        data-testid="sy-ai-drawer"
        aria-label={copy.aiDrawerTitle}
        className="w-full max-w-lg h-full flex flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--sy-surface)',
          borderColor: 'var(--sy-border-strong)',
        }}
      >
        {/* Drawer Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--sy-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="flex items-center justify-center w-7 h-7 rounded-lg shrink-0"
              style={{
                backgroundColor: 'var(--sy-accent-soft)',
                color: 'var(--sy-accent)',
              }}
            >
              <Sparkles size={15} />
            </span>
            <h2 className="text-sm font-bold m-0 truncate">{copy.aiDrawerTitle}</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <nimi-model-pill slot-id={SLOT_KNOWLEDGE_SYNTHESIZER}></nimi-model-pill>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md border cursor-pointer"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border)',
                color: 'var(--sy-text-secondary)',
              }}
              aria-label="Close AI Synthesizer"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Mode Tabs */}
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-lg border"
            style={{
              backgroundColor: 'var(--sy-surface-subtle)',
              borderColor: 'var(--sy-border)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setMode('synthesize-note');
                setErrorText(null);
              }}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor:
                  mode === 'synthesize-note' ? 'var(--sy-surface)' : 'transparent',
                color:
                  mode === 'synthesize-note' ? 'var(--sy-accent)' : 'var(--sy-text-secondary)',
              }}
            >
              {copy.aiModeNote}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('extract-flashcards');
                setErrorText(null);
              }}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor:
                  mode === 'extract-flashcards' ? 'var(--sy-surface)' : 'transparent',
                color:
                  mode === 'extract-flashcards'
                    ? 'var(--sy-accent)'
                    : 'var(--sy-text-secondary)',
              }}
            >
              {copy.aiModeFlashcards}
            </button>
          </div>

          {/* Target Notebook + Active Doc Context */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <label className="inline-flex items-center gap-2">
              <span style={{ color: 'var(--sy-muted)' }}>{copy.aiTargetNotebook}:</span>
              <select
                value={targetNotebookId}
                onChange={(e) => setTargetNotebookId(e.target.value)}
                className="px-2 py-1 rounded border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--sy-bg)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                {workspace.notebooks.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {locale === 'zh' ? nb.nameZh : nb.name}
                  </option>
                ))}
              </select>
            </label>

            <span style={{ color: 'var(--sy-muted)' }}>
              {mode === 'extract-flashcards' && activeDoc
                ? `${locale === 'zh' ? '来源文档' : 'Source'}: ${activeDoc.title.split('·')[0]?.trim()}`
                : `${workspace.documents.length} ${copy.docsUnit}`}
            </span>
          </div>

          {/* Prompt Editor + Sample Button */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sy-ai-prompt-textarea"
                className="text-xs font-semibold"
                style={{ color: 'var(--sy-text-secondary)' }}
              >
                {locale === 'zh' ? '综合提示词' : 'Synthesis Brief'}
              </label>
              <button
                type="button"
                data-testid="sy-ai-sample-btn"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  borderColor: 'var(--sy-border)',
                  color: 'var(--sy-accent)',
                }}
              >
                <Wand2 size={11} />
                <span>{copy.aiSampleBtn}</span>
              </button>
            </div>

            <textarea
              id="sy-ai-prompt-textarea"
              data-testid="sy-ai-input"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={copy.aiPromptPlaceholder}
              className="w-full p-3 rounded-xl border text-xs leading-relaxed outline-none resize-y"
              style={{
                backgroundColor: 'var(--sy-bg)',
                borderColor: 'var(--sy-border-strong)',
                color: 'var(--sy-text)',
              }}
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="sy-ai-generate-btn"
                disabled={streaming}
                onClick={() => void handleGenerate()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--sy-accent)' }}
              >
                <Sparkles size={13} />
                <span>{streaming ? copy.aiGenerating : copy.aiGenerateBtn}</span>
              </button>

              {streaming && (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--sy-surface-subtle)',
                    borderColor: 'var(--sy-border)',
                  }}
                >
                  <Square size={11} />
                  <span>{copy.aiCancelBtn}</span>
                </button>
              )}
            </div>
          </div>

          {/* Error Alert */}
          {errorText && (
            <div
              data-testid="sy-ai-error"
              role="alert"
              className="p-3 rounded-lg border flex items-start gap-2 text-xs"
              style={{
                backgroundColor: 'var(--sy-accent-soft)',
                borderColor: 'var(--sy-accent)',
                color: 'var(--sy-accent)',
              }}
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {/* Live Stream Progress */}
          {streaming && streamPreview && (
            <div
              className="p-3 rounded-lg border text-[11px] font-mono max-h-36 overflow-y-auto whitespace-pre-wrap"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border)',
                color: 'var(--sy-text-secondary)',
              }}
            >
              {streamPreview}
            </div>
          )}

          {/* Parsed Result Preview + 1-Click Save */}
          {draft && (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-emerald)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div
                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                    style={{ color: 'var(--sy-emerald)' }}
                  >
                    <CheckCircle2 size={13} />
                    <span>{locale === 'zh' ? '已合成结构化块笔记' : 'Synthesized Block Note Ready'}</span>
                  </div>
                  <h3 className="text-sm font-bold m-0 leading-snug">
                    {draft.icon} {draft.title}
                  </h3>
                  <p className="text-xs m-0" style={{ color: 'var(--sy-text-secondary)' }}>
                    {draft.summary}
                  </p>
                </div>
              </div>

              {/* Metrics */}
              <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <span
                  className="px-2 py-0.5 rounded-full font-medium"
                  style={{
                    backgroundColor: 'var(--sy-surface)',
                    color: 'var(--sy-text-secondary)',
                  }}
                >
                  {draft.blocks.length} {copy.blocksUnit}
                </span>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium"
                  style={{
                    backgroundColor: 'var(--sy-accent-soft)',
                    color: 'var(--sy-accent)',
                  }}
                >
                  <Link2 size={11} />
                  <span>
                    {draftLinkStats.blockRefs} (()) · {draftLinkStats.wikiLinks} [[]]
                  </span>
                </span>
                {draft.flashcards.length > 0 && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium"
                    style={{
                      backgroundColor: 'var(--sy-amber-soft)',
                      color: 'var(--sy-amber)',
                    }}
                  >
                    <Layers size={11} />
                    <span>
                      {draft.flashcards.length}{' '}
                      {locale === 'zh' ? '张闪卡' : 'flashcards'}
                    </span>
                  </span>
                )}
              </div>

              {/* Tags */}
              <div className="flex items-center gap-1 flex-wrap">
                {draft.tags.map((tag) => (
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

              {/* Preview of first few blocks */}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {draft.blocks.slice(0, 5).map((blk, i) => (
                  <div
                    key={i}
                    className="p-2 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--sy-surface)',
                      borderColor: 'var(--sy-border)',
                    }}
                  >
                    <span
                      className="font-mono text-[10px] uppercase mr-1.5 px-1 py-0.5 rounded"
                      style={{
                        backgroundColor: 'var(--sy-surface-subtle)',
                        color: 'var(--sy-muted)',
                      }}
                    >
                      {blk.type}
                    </span>
                    <span>{blk.content}</span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                data-testid="sy-ai-save-btn"
                onClick={handleSaveNote}
                className="w-full py-2.5 px-4 rounded-lg text-xs font-bold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--sy-accent)' }}
              >
                {copy.aiSaveNoteBtn}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
