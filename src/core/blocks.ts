import type {
  CalloutTone,
  FlashcardState,
  SyBlock,
  SyBlockType,
  SyDocument,
  SyNotebook,
  SyWorkspace,
} from './types';

/**
 * Standard SiYuan Block ID format: 14-digit timestamp + '-' + 7 lowercase alphanumerics.
 * Example: `20260418102030-a1b2c3d`
 */
export const SIYUAN_BLOCK_ID_REGEX = /^\d{14}-[a-z0-9]{7}$/;

const BLOCK_REF_PATTERN = /\(\((\d{14}-[a-z0-9]{7})(?:\s+["']([^"']+)["'])?\)\)/g;
const WIKI_LINK_PATTERN = /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g;
const INLINE_TAG_PATTERN = /(^|[\s([（【，。；：])#([\p{L}\p{N}_/-]{1,36})/gu;

let blockIdCounter = 0;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function randomBase36(length: number): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const idx = Math.floor(Math.random() * alphabet.length);
    out += alphabet[idx]!;
  }
  return out;
}

/**
 * Generates a unique, valid SiYuan Block ID (`YYYYMMDDHHmmss-xxxxxxx`).
 */
export function generateBlockId(date: Date = new Date()): string {
  const ts =
    String(date.getFullYear()) +
    pad2(date.getMonth() + 1) +
    pad2(date.getDate()) +
    pad2(date.getHours()) +
    pad2(date.getMinutes()) +
    pad2(date.getSeconds());
  blockIdCounter = (blockIdCounter + 1) % 1296;
  const seq = blockIdCounter.toString(36).padStart(2, '0');
  const rand = randomBase36(5);
  return `${ts}-${seq}${rand}`;
}

export function isValidBlockId(id: string): boolean {
  return SIYUAN_BLOCK_ID_REGEX.test(id.trim());
}

export interface BlockReferenceMatch {
  readonly blockId: string;
  readonly anchor: string;
  readonly raw: string;
  readonly index: number;
}

export interface WikiLinkMatch {
  readonly targetTitle: string;
  readonly alias: string;
  readonly raw: string;
  readonly index: number;
}

export type InlineToken =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'block-ref'; readonly blockId: string; readonly anchor: string; readonly raw: string }
  | { readonly kind: 'wiki-link'; readonly targetTitle: string; readonly alias: string; readonly raw: string }
  | { readonly kind: 'tag'; readonly tag: string; readonly raw: string }
  | { readonly kind: 'code'; readonly value: string }
  | { readonly kind: 'bold'; readonly value: string };

/**
 * Extracts all SiYuan `((block-id "anchor"))` references from text.
 */
export function extractBlockReferences(text: string): BlockReferenceMatch[] {
  const matches: BlockReferenceMatch[] = [];
  const regex = new RegExp(BLOCK_REF_PATTERN.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const blockId = m[1]!;
    const anchor = (m[2] ?? '').trim() || blockId;
    matches.push({
      blockId,
      anchor,
      raw: m[0],
      index: m.index,
    });
  }
  return matches;
}

/**
 * Extracts all `[[Note Title]]` or `[[Note Title|Alias]]` wiki links from text.
 */
export function extractWikiLinks(text: string): WikiLinkMatch[] {
  const matches: WikiLinkMatch[] = [];
  const regex = new RegExp(WIKI_LINK_PATTERN.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const targetTitle = m[1]!.trim();
    const alias = (m[2] ?? '').trim() || targetTitle;
    if (targetTitle) {
      matches.push({
        targetTitle,
        alias,
        raw: m[0],
        index: m.index,
      });
    }
  }
  return matches;
}

/**
 * Extracts unique `#tags` from block text while ignoring hex colors.
 */
export function extractInlineTags(text: string): string[] {
  const tags = new Set<string>();
  const regex = new RegExp(INLINE_TAG_PATTERN.source, 'gu');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const candidate = m[2]!.trim();
    if (/^[0-9a-fA-F]{3,6}$/.test(candidate)) continue;
    tags.add(candidate);
  }
  return [...tags];
}

/**
 * Tokenizes inline SiYuan syntax (`((id "anchor"))`, `[[Title]]`, `#tag`, `` `code` ``, `**bold**`)
 * for rich rendering with hover popovers and click-to-jump.
 */
export function parseInlineTokens(text: string): InlineToken[] {
  if (!text) return [];
  const combined =
    /\(\((\d{14}-[a-z0-9]{7})(?:\s+["']([^"']+)["'])?\)\)|\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]|`([^`\n]+)`|\*\*([^*\n]+)\*\*|(^|[\s([（【，。；：])#([\p{L}\p{N}_/-]{1,36})/gu;

  const tokens: InlineToken[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = combined.exec(text)) !== null) {
    const full = match[0];
    const start = match.index;

    if (match[7] !== undefined && match[8] !== undefined) {
      const prefix = match[7];
      const tagName = match[8];
      if (/^[0-9a-fA-F]{3,6}$/.test(tagName)) {
        continue;
      }
      const tagStart = start + prefix.length;
      if (tagStart > cursor) {
        tokens.push({ kind: 'text', value: text.slice(cursor, tagStart) });
      }
      tokens.push({ kind: 'tag', tag: tagName, raw: `#${tagName}` });
      cursor = start + full.length;
      continue;
    }

    if (start > cursor) {
      tokens.push({ kind: 'text', value: text.slice(cursor, start) });
    }

    if (match[1]) {
      tokens.push({
        kind: 'block-ref',
        blockId: match[1],
        anchor: (match[2] ?? '').trim() || match[1],
        raw: full,
      });
    } else if (match[3]) {
      const targetTitle = match[3].trim();
      const alias = (match[4] ?? '').trim() || targetTitle;
      tokens.push({
        kind: 'wiki-link',
        targetTitle,
        alias,
        raw: full,
      });
    } else if (match[5]) {
      tokens.push({ kind: 'code', value: match[5] });
    } else if (match[6]) {
      tokens.push({ kind: 'bold', value: match[6] });
    }

    cursor = start + full.length;
  }

  if (cursor < text.length) {
    tokens.push({ kind: 'text', value: text.slice(cursor) });
  }

  return tokens;
}

export function createBlock(options: {
  readonly id?: string;
  readonly type?: SyBlockType;
  readonly content?: string;
  readonly indent?: number;
  readonly headingLevel?: 1 | 2 | 3;
  readonly checked?: boolean;
  readonly calloutTone?: CalloutTone;
  readonly codeLang?: string;
  readonly tags?: readonly string[];
  readonly attrs?: Readonly<Record<string, string>>;
  readonly flashcard?: FlashcardState;
  readonly now?: Date;
}): SyBlock {
  const now = options.now ?? new Date();
  const iso = now.toISOString();
  const id = options.id && isValidBlockId(options.id) ? options.id : generateBlockId(now);
  const type = options.type ?? 'paragraph';
  const content = options.content ?? '';
  const inlineTags = extractInlineTags(content);
  const mergedTags = Array.from(new Set([...(options.tags ?? []), ...inlineTags]));

  return {
    id,
    type,
    content,
    indent: Math.max(0, Math.min(3, options.indent ?? 0)),
    ...(type === 'heading' ? { headingLevel: options.headingLevel ?? 2 } : {}),
    ...(type === 'todo' ? { checked: Boolean(options.checked) } : {}),
    ...(type === 'callout' ? { calloutTone: options.calloutTone ?? 'info' } : {}),
    ...(type === 'code' ? { codeLang: options.codeLang ?? 'typescript' } : {}),
    tags: mergedTags,
    attrs: { ...(options.attrs ?? {}) },
    ...(options.flashcard ? { flashcard: options.flashcard } : {}),
    createdAt: iso,
    updatedAt: iso,
  };
}

export interface IndexedBlockEntry {
  readonly block: SyBlock;
  readonly doc: SyDocument;
  readonly notebook: SyNotebook | undefined;
}

export interface WorkspaceBlockIndex {
  readonly blockById: ReadonlyMap<string, IndexedBlockEntry>;
  readonly docById: ReadonlyMap<string, SyDocument>;
  readonly notebookById: ReadonlyMap<string, SyNotebook>;
  readonly docByTitleKey: ReadonlyMap<string, SyDocument>;
}

export function normalizeTitleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Builds fast lookup tables for blocks, documents, notebooks, and bilingual title aliases.
 */
export function buildBlockIndex(workspace: SyWorkspace): WorkspaceBlockIndex {
  const notebookById = new Map<string, SyNotebook>();
  for (const nb of workspace.notebooks) {
    notebookById.set(nb.id, nb);
  }

  const blockById = new Map<string, IndexedBlockEntry>();
  const docById = new Map<string, SyDocument>();
  const docByTitleKey = new Map<string, SyDocument>();

  for (const doc of workspace.documents) {
    docById.set(doc.id, doc);
    const fullKey = normalizeTitleKey(doc.title);
    if (fullKey) {
      docByTitleKey.set(fullKey, doc);
    }
    // Also index bilingual parts separated by `·` or `—` when unambiguous
    const parts = doc.title.split(/[·—|]/).map((s) => normalizeTitleKey(s)).filter(Boolean);
    for (const part of parts) {
      if (part.length >= 2 && !docByTitleKey.has(part)) {
        docByTitleKey.set(part, doc);
      }
    }

    const notebook = notebookById.get(doc.notebookId);
    for (const block of doc.blocks) {
      blockById.set(block.id, { block, doc, notebook });
    }
  }

  return { blockById, docById, notebookById, docByTitleKey };
}

export interface ResolvedTargetPreview {
  readonly kind: 'block' | 'doc';
  readonly docId: string;
  readonly docTitle: string;
  readonly blockId: string;
  readonly blockType: SyBlockType | 'document';
  readonly notebookName: string;
  readonly notebookColor: string;
  readonly snippet: string;
}

export function resolveBlockReference(
  index: WorkspaceBlockIndex,
  blockId: string,
): ResolvedTargetPreview | null {
  const entry = index.blockById.get(blockId);
  if (entry) {
    return {
      kind: 'block',
      docId: entry.doc.id,
      docTitle: entry.doc.title,
      blockId: entry.block.id,
      blockType: entry.block.type,
      notebookName: entry.notebook?.nameZh ?? entry.notebook?.name ?? '',
      notebookColor: entry.notebook?.color ?? '#d23f31',
      snippet: entry.block.content,
    };
  }
  const doc = index.docById.get(blockId);
  if (doc) {
    const nb = index.notebookById.get(doc.notebookId);
    return {
      kind: 'doc',
      docId: doc.id,
      docTitle: doc.title,
      blockId: doc.blocks[0]?.id ?? doc.id,
      blockType: 'document',
      notebookName: nb?.nameZh ?? nb?.name ?? '',
      notebookColor: nb?.color ?? '#d23f31',
      snippet: doc.blocks[0]?.content ?? doc.title,
    };
  }
  return null;
}

export function resolveWikiLink(
  index: WorkspaceBlockIndex,
  targetTitle: string,
): ResolvedTargetPreview | null {
  const needle = normalizeTitleKey(targetTitle);
  if (!needle) return null;

  let doc = index.docByTitleKey.get(needle);
  if (!doc) {
    for (const candidate of index.docById.values()) {
      const normalized = normalizeTitleKey(candidate.title);
      if (normalized.includes(needle) || needle.includes(normalized)) {
        doc = candidate;
        break;
      }
    }
  }
  if (!doc) return null;

  const nb = index.notebookById.get(doc.notebookId);
  const summaryBlock =
    doc.blocks.find((b) => b.type === 'paragraph' || b.type === 'callout') ?? doc.blocks[0];
  return {
    kind: 'doc',
    docId: doc.id,
    docTitle: doc.title,
    blockId: summaryBlock?.id ?? doc.id,
    blockType: summaryBlock?.type ?? 'document',
    notebookName: nb?.nameZh ?? nb?.name ?? '',
    notebookColor: nb?.color ?? '#d23f31',
    snippet: summaryBlock?.content ?? doc.title,
  };
}

export interface IncomingBacklinkItem {
  readonly sourceDocId: string;
  readonly sourceDocTitle: string;
  readonly sourceBlockId: string;
  readonly sourceNotebookColor: string;
  readonly sourceContent: string;
  readonly kind: 'block-ref' | 'wiki-link';
  readonly matchedTargetBlockId: string;
  readonly anchor: string;
}

export interface OutgoingReferenceItem {
  readonly sourceBlockId: string;
  readonly kind: 'block-ref' | 'wiki-link';
  readonly raw: string;
  readonly anchor: string;
  readonly resolved: boolean;
  readonly targetDocId: string | null;
  readonly targetDocTitle: string | null;
  readonly targetBlockId: string | null;
  readonly targetSnippet: string | null;
}

export interface DocumentOutlineItem {
  readonly blockId: string;
  readonly level: 1 | 2 | 3;
  readonly text: string;
}

export interface DocumentRelations {
  readonly incoming: readonly IncomingBacklinkItem[];
  readonly outgoing: readonly OutgoingReferenceItem[];
  readonly outline: readonly DocumentOutlineItem[];
}

/**
 * Computes automatic Incoming Backlinks, Outgoing References, and Document Outline (TOC)
 * for the active document across the entire workspace.
 */
export function extractDocumentRelations(
  workspace: SyWorkspace,
  activeDocId: string,
  precomputedIndex?: WorkspaceBlockIndex,
): DocumentRelations {
  const index = precomputedIndex ?? buildBlockIndex(workspace);
  const activeDoc = index.docById.get(activeDocId);
  if (!activeDoc) {
    return { incoming: [], outgoing: [], outline: [] };
  }

  const activeBlockIds = new Set<string>([activeDoc.id, ...activeDoc.blocks.map((b) => b.id)]);

  // 1. Outline (TOC)
  const outline: DocumentOutlineItem[] = activeDoc.blocks
    .filter((b) => b.type === 'heading' && b.content.trim().length > 0)
    .map((b) => ({
      blockId: b.id,
      level: b.headingLevel ?? 2,
      text: b.content.trim(),
    }));

  // 2. Outgoing References
  const outgoing: OutgoingReferenceItem[] = [];
  for (const block of activeDoc.blocks) {
    for (const ref of extractBlockReferences(block.content)) {
      const target = resolveBlockReference(index, ref.blockId);
      outgoing.push({
        sourceBlockId: block.id,
        kind: 'block-ref',
        raw: ref.raw,
        anchor: ref.anchor,
        resolved: Boolean(target),
        targetDocId: target?.docId ?? null,
        targetDocTitle: target?.docTitle ?? null,
        targetBlockId: target?.blockId ?? ref.blockId,
        targetSnippet: target?.snippet ?? null,
      });
    }
    for (const link of extractWikiLinks(block.content)) {
      const target = resolveWikiLink(index, link.targetTitle);
      outgoing.push({
        sourceBlockId: block.id,
        kind: 'wiki-link',
        raw: link.raw,
        anchor: link.alias,
        resolved: Boolean(target),
        targetDocId: target?.docId ?? null,
        targetDocTitle: target?.docTitle ?? link.targetTitle,
        targetBlockId: target?.blockId ?? null,
        targetSnippet: target?.snippet ?? null,
      });
    }
  }

  // 3. Incoming Backlinks from all documents
  const incoming: IncomingBacklinkItem[] = [];
  for (const doc of workspace.documents) {
    const nbColor = index.notebookById.get(doc.notebookId)?.color ?? '#64748b';
    for (const block of doc.blocks) {
      for (const ref of extractBlockReferences(block.content)) {
        if (activeBlockIds.has(ref.blockId) && doc.id !== activeDoc.id) {
          incoming.push({
            sourceDocId: doc.id,
            sourceDocTitle: doc.title,
            sourceBlockId: block.id,
            sourceNotebookColor: nbColor,
            sourceContent: block.content,
            kind: 'block-ref',
            matchedTargetBlockId: ref.blockId,
            anchor: ref.anchor,
          });
        }
      }
      for (const link of extractWikiLinks(block.content)) {
        const target = resolveWikiLink(index, link.targetTitle);
        if (target && target.docId === activeDoc.id && doc.id !== activeDoc.id) {
          incoming.push({
            sourceDocId: doc.id,
            sourceDocTitle: doc.title,
            sourceBlockId: block.id,
            sourceNotebookColor: nbColor,
            sourceContent: block.content,
            kind: 'wiki-link',
            matchedTargetBlockId: activeDoc.blocks[0]?.id ?? activeDoc.id,
            anchor: link.alias,
          });
        }
      }
    }
  }

  return { incoming, outgoing, outline };
}

/**
 * Collects all tags used across a document (doc-level + block-level + inline `#tags`).
 */
export function collectDocumentTags(doc: SyDocument): string[] {
  const set = new Set<string>(doc.tags);
  for (const block of doc.blocks) {
    for (const tag of block.tags) set.add(tag);
    for (const tag of extractInlineTags(block.content)) set.add(tag);
  }
  return [...set];
}

export function countWorkspaceBlocks(workspace: SyWorkspace): number {
  return workspace.documents.reduce((acc, doc) => acc + doc.blocks.length, 0);
}
