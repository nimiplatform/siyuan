import { useState } from 'react';
import { Check, Copy, Download, FileCode2, FileJson, RotateCcw, Upload } from 'lucide-react';
import {
  exportDocumentMarkdown,
  exportWorkspaceJson,
  exportWorkspaceMarkdownBundle,
  importMarkdownDocument,
  importWorkspaceJson,
} from '@/core/export';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SyDocument, SyWorkspace } from '@/core/types';

export interface ExportImportViewProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly workspace: SyWorkspace;
  readonly activeDoc: SyDocument | null;
  readonly onImportWorkspace: (next: SyWorkspace) => void;
  readonly onImportDocument: (doc: SyDocument) => void;
  readonly onResetWorkspace: () => void;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportImportView({
  copy,
  locale,
  workspace,
  activeDoc,
  onImportWorkspace,
  onImportDocument,
  onResetWorkspace,
}: ExportImportViewProps) {
  const [importText, setImportText] = useState('');
  const [targetNotebookId, setTargetNotebookId] = useState(
    workspace.notebooks[0]?.id ?? 'nb-pkm',
  );
  const [statusMessage, setStatusMessage] = useState<{
    readonly tone: 'ok' | 'err';
    readonly text: string;
  } | null>(null);
  const [copiedMode, setCopiedMode] = useState<'json' | 'md' | null>(null);

  const activeNotebook = workspace.notebooks.find((n) => n.id === activeDoc?.notebookId);
  const activeMdPreview = activeDoc
    ? exportDocumentMarkdown(activeDoc, activeNotebook)
    : '';

  const handleExportJson = () => {
    const payload = exportWorkspaceJson(workspace);
    triggerDownload('siyuan-workspace-archive.sy.json', payload, 'application/json');
    setStatusMessage({
      tone: 'ok',
      text:
        locale === 'zh'
          ? `已导出完整 JSON 工作区（${workspace.documents.length} 篇文档）。`
          : `Exported full SiYuan JSON Archive (${workspace.documents.length} documents).`,
    });
  };

  const handleExportMarkdownBundle = () => {
    const payload = exportWorkspaceMarkdownBundle(workspace);
    triggerDownload('siyuan-markdown-bundle.md', payload, 'text/markdown;charset=utf-8');
    setStatusMessage({
      tone: 'ok',
      text:
        locale === 'zh'
          ? `已导出 Markdown + Frontmatter 文档包（${workspace.documents.length} 篇文档）。`
          : `Exported Markdown + Frontmatter bundle (${workspace.documents.length} documents).`,
    });
  };

  const handleCopyPayload = (mode: 'json' | 'md') => {
    const payload =
      mode === 'json'
        ? exportWorkspaceJson(workspace)
        : exportWorkspaceMarkdownBundle(workspace);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(payload).catch(() => undefined);
    }
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode(null), 1500);
  };

  const handleImportJson = () => {
    const result = importWorkspaceJson(importText);
    if (!result.ok) {
      setStatusMessage({ tone: 'err', text: result.error });
      return;
    }
    onImportWorkspace(result.workspace);
    setImportText('');
    setStatusMessage({
      tone: 'ok',
      text:
        locale === 'zh'
          ? `成功导入 JSON 工作区：${result.workspace.documents.length} 篇文档。`
          : `Imported JSON workspace (${result.workspace.documents.length} documents).`,
    });
  };

  const handleImportMarkdown = () => {
    const result = importMarkdownDocument(importText, targetNotebookId);
    if (!result.ok) {
      setStatusMessage({ tone: 'err', text: result.error });
      return;
    }
    onImportDocument(result.document);
    setImportText('');
    setStatusMessage({
      tone: 'ok',
      text:
        locale === 'zh'
          ? `成功导入 Markdown 文档「${result.document.title}」。`
          : `Imported Markdown note "${result.document.title}".`,
    });
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto p-6"
      style={{ backgroundColor: 'var(--sy-bg)' }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-bold m-0 flex items-center gap-2">
              <Download size={18} style={{ color: 'var(--sy-accent)' }} />
              <span>{copy.exportTitle}</span>
            </h1>
            <p className="text-xs m-0 mt-1" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh'
                ? '所有数据默认保存在本地浏览器 localStorage，支持完整 SiYuan JSON 归档与带 IAL 块 ID 的 Markdown 导入导出。'
                : 'Your vault lives in localStorage on this device and exports cleanly as SiYuan JSON or Markdown + Frontmatter with IAL Block IDs.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onResetWorkspace}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
              color: 'var(--sy-text-secondary)',
            }}
          >
            <RotateCcw size={13} />
            <span>{copy.resetSeedBtn}</span>
          </button>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="px-4 py-2.5 rounded-lg border text-xs font-medium"
            style={{
              backgroundColor:
                statusMessage.tone === 'ok'
                  ? 'var(--sy-emerald-soft)'
                  : 'var(--sy-accent-soft)',
              borderColor:
                statusMessage.tone === 'ok' ? 'var(--sy-emerald)' : 'var(--sy-accent)',
              color:
                statusMessage.tone === 'ok' ? 'var(--sy-emerald)' : 'var(--sy-accent)',
            }}
          >
            {statusMessage.text}
          </div>
        )}

        {/* Export Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className="p-4 rounded-xl border space-y-3"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <FileJson size={16} style={{ color: 'var(--sy-accent)' }} />
              <span>SiYuan JSON Workspace Archive</span>
            </div>
            <p className="text-xs m-0 leading-relaxed" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh'
                ? '完整保留笔记本配色、文档树层级、所有思源块 ID、块属性及 FSRS 闪卡复习进度。'
                : 'Preserves notebooks, document tree hierarchy, all SiYuan Block IDs, IAL attributes, and FSRS flashcard schedules.'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--sy-accent)' }}
              >
                <Download size={13} />
                <span>{copy.exportJsonBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopyPayload('json')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                {copiedMode === 'json' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedMode === 'json' ? copy.copied : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div
            className="p-4 rounded-xl border space-y-3"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <FileCode2 size={16} style={{ color: 'var(--sy-blue)' }} />
              <span>Markdown + Frontmatter Bundle</span>
            </div>
            <p className="text-xs m-0 leading-relaxed" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh'
                ? '导出带 YAML Frontmatter 与 {: id="..."} IAL 块标记的纯文本 Markdown，兼容外部知识库。'
                : 'Portable plain-text Markdown with YAML frontmatter and {: id="..."} IAL markers for every block.'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportMarkdownBundle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--sy-blue)' }}
              >
                <Download size={13} />
                <span>{copy.exportMdBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopyPayload('md')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--sy-surface-subtle)',
                  borderColor: 'var(--sy-border)',
                }}
              >
                {copiedMode === 'md' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedMode === 'md' ? copy.copied : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Import Panel */}
        <section
          className="p-5 rounded-xl border space-y-3"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold m-0 flex items-center gap-2">
              <Upload size={15} style={{ color: 'var(--sy-accent)' }} />
              <span>{copy.importTitle}</span>
            </h2>

            <label className="inline-flex items-center gap-2 text-xs">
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
          </div>

          <textarea
            aria-label="Import Payload"
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '在此粘贴 SiYuan JSON 归档或带 YAML Frontmatter 的 Markdown 内容…'
                : 'Paste a SiYuan JSON archive or Markdown with YAML frontmatter here…'
            }
            className="w-full p-3 rounded-lg border font-mono text-xs outline-none resize-y"
            style={{
              backgroundColor: 'var(--sy-bg)',
              borderColor: 'var(--sy-border-strong)',
              color: 'var(--sy-text)',
            }}
          />

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleImportMarkdown}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--sy-accent)' }}
            >
              {copy.importMdBtn}
            </button>
            <button
              type="button"
              onClick={handleImportJson}
              className="px-3.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border-strong)',
              }}
            >
              {copy.importJsonBtn}
            </button>
          </div>
        </section>

        {/* Active Doc Markdown Live Preview */}
        {activeDoc && (
          <section
            className="p-4 rounded-xl border space-y-2"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
            }}
          >
            <div className="text-xs font-semibold" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh'
                ? `当前文档 Markdown + IAL 预览：${activeDoc.title}`
                : `Active Document Markdown + IAL Preview: ${activeDoc.title}`}
            </div>
            <pre
              className="m-0 p-3 rounded-lg text-xs font-mono overflow-x-auto max-h-60"
              style={{
                backgroundColor: 'var(--sy-code-bg)',
                color: 'var(--sy-code-text)',
              }}
            >
              {activeMdPreview}
            </pre>
          </section>
        )}
      </div>
    </div>
  );
}
