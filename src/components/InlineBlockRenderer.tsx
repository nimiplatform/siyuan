import { useState } from 'react';
import { Link2, FileSymlink } from 'lucide-react';
import {
  parseInlineTokens,
  resolveBlockReference,
  resolveWikiLink,
  type ResolvedTargetPreview,
  type WorkspaceBlockIndex,
} from '@/core/blocks';

export interface InlineBlockRendererProps {
  readonly content: string;
  readonly index: WorkspaceBlockIndex;
  readonly onJumpToTarget: (docId: string, blockId?: string) => void;
  readonly onTagClick?: (tag: string) => void;
}

interface ActivePopover {
  readonly key: string;
  readonly resolved: ResolvedTargetPreview | null;
  readonly rawLabel: string;
  readonly kind: 'block-ref' | 'wiki-link';
}

/**
 * Renders SiYuan inline text with interactive `((block-id "anchor"))` references,
 * `[[Wiki Links]]`, `#tags`, inline code, and bold spans.
 * Hovering over a block ref or wiki link displays a live target-block preview popover;
 * clicking jumps directly to the referenced document and block.
 */
export function InlineBlockRenderer({
  content,
  index,
  onJumpToTarget,
  onTagClick,
}: InlineBlockRendererProps) {
  const [popover, setPopover] = useState<ActivePopover | null>(null);
  const tokens = parseInlineTokens(content);

  if (tokens.length === 0) {
    return <span style={{ color: 'var(--sy-muted)' }}>—</span>;
  }

  return (
    <span className="leading-relaxed whitespace-pre-wrap break-words">
      {tokens.map((token, idx) => {
        if (token.kind === 'text') {
          return <span key={idx}>{token.value}</span>;
        }
        if (token.kind === 'code') {
          return (
            <code
              key={idx}
              className="px-1.5 py-0.5 mx-0.5 rounded text-[0.86em] font-mono border"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border)',
                color: 'var(--sy-accent)',
              }}
            >
              {token.value}
            </code>
          );
        }
        if (token.kind === 'bold') {
          return (
            <strong key={idx} className="font-semibold">
              {token.value}
            </strong>
          );
        }
        if (token.kind === 'tag') {
          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTagClick?.(token.tag);
              }}
              className="inline-flex items-center px-1.5 py-0.2 mx-0.5 rounded text-[0.84em] font-medium cursor-pointer transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--sy-blue-soft)',
                color: 'var(--sy-blue)',
              }}
            >
              #{token.tag}
            </button>
          );
        }

        if (token.kind === 'block-ref') {
          const resolved = resolveBlockReference(index, token.blockId);
          const popKey = `ref-${idx}-${token.blockId}`;
          const isOpen = popover?.key === popKey;
          return (
            <span
              key={idx}
              className="relative inline-block"
              onMouseEnter={() =>
                setPopover({
                  key: popKey,
                  resolved,
                  rawLabel: token.blockId,
                  kind: 'block-ref',
                })
              }
              onMouseLeave={() => setPopover((prev) => (prev?.key === popKey ? null : prev))}
            >
              <button
                type="button"
                data-block-ref={token.blockId}
                onClick={(e) => {
                  e.stopPropagation();
                  if (resolved) {
                    onJumpToTarget(resolved.docId, resolved.blockId);
                  }
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.2 mx-0.5 rounded text-[0.92em] font-medium border-b border-dashed cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--sy-accent-soft)',
                  borderColor: 'var(--sy-accent)',
                  color: 'var(--sy-accent)',
                }}
                title={resolved ? `${resolved.docTitle} (${token.blockId})` : `Unresolved ref: ${token.blockId}`}
              >
                <FileSymlink size={12} className="shrink-0" />
                <span>{token.anchor}</span>
              </button>

              {isOpen && (
                <RefHoverPopover
                  resolved={resolved}
                  rawLabel={token.blockId}
                  kind="block-ref"
                />
              )}
            </span>
          );
        }

        // wiki-link
        const resolved = resolveWikiLink(index, token.targetTitle);
        const popKey = `wiki-${idx}-${token.targetTitle}`;
        const isOpen = popover?.key === popKey;
        return (
          <span
            key={idx}
            className="relative inline-block"
            onMouseEnter={() =>
              setPopover({
                key: popKey,
                resolved,
                rawLabel: token.targetTitle,
                kind: 'wiki-link',
              })
            }
            onMouseLeave={() => setPopover((prev) => (prev?.key === popKey ? null : prev))}
          >
            <button
              type="button"
              data-wiki-link={token.targetTitle}
              onClick={(e) => {
                e.stopPropagation();
                if (resolved) {
                  onJumpToTarget(resolved.docId, resolved.blockId);
                }
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.2 mx-0.5 rounded text-[0.92em] font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: resolved ? 'var(--sy-emerald-soft)' : 'var(--sy-surface-subtle)',
                color: resolved ? 'var(--sy-emerald)' : 'var(--sy-muted)',
              }}
              title={resolved ? resolved.docTitle : `Unresolved link: ${token.targetTitle}`}
            >
              <Link2 size={12} className="shrink-0" />
              <span>{token.alias}</span>
            </button>

            {isOpen && (
              <RefHoverPopover
                resolved={resolved}
                rawLabel={token.targetTitle}
                kind="wiki-link"
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

function RefHoverPopover({
  resolved,
  rawLabel,
  kind,
}: {
  readonly resolved: ResolvedTargetPreview | null;
  readonly rawLabel: string;
  readonly kind: 'block-ref' | 'wiki-link';
}) {
  return (
    <span
      role="tooltip"
      className="block absolute left-0 top-full mt-1.5 z-50 w-72 p-3 rounded-lg border text-left pointer-events-none"
      style={{
        backgroundColor: 'var(--sy-surface)',
        borderColor: 'var(--sy-border-strong)',
        boxShadow: 'var(--sy-shadow-popover)',
      }}
    >
      {resolved ? (
        <>
          <span className="flex items-center justify-between gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold truncate">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: resolved.notebookColor }}
              />
              <span className="truncate" style={{ color: 'var(--sy-text-secondary)' }}>
                {resolved.notebookName}
              </span>
            </span>
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                color: 'var(--sy-muted)',
              }}
            >
              {kind === 'block-ref' ? resolved.blockId : resolved.blockType}
            </span>
          </span>
          <span
            className="block text-xs font-semibold mb-1 truncate"
            style={{ color: 'var(--sy-text)' }}
          >
            {resolved.docTitle}
          </span>
          <span
            className="block text-xs leading-snug line-clamp-3"
            style={{ color: 'var(--sy-text-secondary)' }}
          >
            {resolved.snippet}
          </span>
        </>
      ) : (
        <span className="block text-xs" style={{ color: 'var(--sy-muted)' }}>
          Unresolved {kind === 'block-ref' ? `((${rawLabel}))` : `[[${rawLabel}]]`}
        </span>
      )}
    </span>
  );
}
