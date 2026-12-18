import { createBlock, extractInlineTags, generateBlockId, isValidBlockId } from './blocks';
import type {
  CalloutTone,
  SyBlock,
  SyBlockType,
  SyDocument,
  SyNotebook,
  SyWorkspace,
} from './types';
import { NOTEBOOK_COLORS } from './types';

export interface SiYuanWorkspaceArchive {
  readonly format: 'siyuan-nimi-workspace';
  readonly version: 1;
  readonly exportedAt: string;
  readonly workspace: SyWorkspace;
}

/**
 * Serializes the entire workspace into a portable SiYuan JSON Workspace Archive.
 */
export function exportWorkspaceJson(workspace: SyWorkspace): string {
  const archive: SiYuanWorkspaceArchive = {
    format: 'siyuan-nimi-workspace',
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace,
  };
  return JSON.stringify(archive, null, 2);
}

function sanitizeBlock(raw: unknown, now: Date): SyBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const validTypes = new Set<SyBlockType>([
    'heading',
    'paragraph',
    'callout',
    'todo',
    'code',
    'quote',
    'math',
  ]);
  const type: SyBlockType =
    typeof obj.type === 'string' && validTypes.has(obj.type as SyBlockType)
      ? (obj.type as SyBlockType)
      : 'paragraph';
  const content = typeof obj.content === 'string' ? obj.content : '';
  const id =
    typeof obj.id === 'string' && isValidBlockId(obj.id) ? obj.id : generateBlockId(now);
  const indent =
    typeof obj.indent === 'number' && Number.isFinite(obj.indent)
      ? Math.max(0, Math.min(3, Math.floor(obj.indent)))
      : 0;
  const tags = Array.isArray(obj.tags)
    ? obj.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];
  const attrs: Record<string, string> = {};
  if (obj.attrs && typeof obj.attrs === 'object' && !Array.isArray(obj.attrs)) {
    for (const [k, v] of Object.entries(obj.attrs as Record<string, unknown>)) {
      if (typeof v === 'string' && k.trim()) {
        attrs[k.trim()] = v;
      }
    }
  }

  const block = createBlock({
    id,
    type,
    content,
    indent,
    headingLevel:
      obj.headingLevel === 1 || obj.headingLevel === 2 || obj.headingLevel === 3
        ? obj.headingLevel
        : 2,
    checked: typeof obj.checked === 'boolean' ? obj.checked : undefined,
    calloutTone:
      obj.calloutTone === 'info' ||
      obj.calloutTone === 'tip' ||
      obj.calloutTone === 'warn' ||
      obj.calloutTone === 'note'
        ? obj.calloutTone
        : 'info',
    codeLang: typeof obj.codeLang === 'string' ? obj.codeLang : undefined,
    tags,
    attrs,
    now,
  });

  if (obj.flashcard && typeof obj.flashcard === 'object') {
    const fc = obj.flashcard as Record<string, unknown>;
    if (fc.enabled === true) {
      return {
        ...block,
        flashcard: {
          enabled: true,
          front: typeof fc.front === 'string' ? fc.front : content,
          back: typeof fc.back === 'string' ? fc.back : content,
          intervalDays: typeof fc.intervalDays === 'number' ? fc.intervalDays : 0,
          stability: typeof fc.stability === 'number' ? fc.stability : 1,
          difficulty: typeof fc.difficulty === 'number' ? fc.difficulty : 5,
          reps: typeof fc.reps === 'number' ? fc.reps : 0,
          lapses: typeof fc.lapses === 'number' ? fc.lapses : 0,
          dueAt: typeof fc.dueAt === 'string' ? fc.dueAt : now.toISOString(),
          lastReviewedAt: typeof fc.lastReviewedAt === 'string' ? fc.lastReviewedAt : null,
          lastRating:
            fc.lastRating === 'again' ||
            fc.lastRating === 'hard' ||
            fc.lastRating === 'good' ||
            fc.lastRating === 'easy'
              ? fc.lastRating
              : null,
        },
      };
    }
  }

  return block;
}

/**
 * Validates and imports a SiYuan JSON Workspace Archive (or raw workspace object).
 */
export function importWorkspaceJson(
  raw: string,
): { readonly ok: true; readonly workspace: SyWorkspace } | { readonly ok: false; readonly error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON payload. Please provide a valid SiYuan JSON archive.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'JSON root must be an object.' };
  }

  const root = parsed as Record<string, unknown>;
  const candidate =
    root.workspace && typeof root.workspace === 'object'
      ? (root.workspace as Record<string, unknown>)
      : root;

  if (!Array.isArray(candidate.notebooks) || !Array.isArray(candidate.documents)) {
    return {
      ok: false,
      error: 'Workspace JSON must contain `notebooks` and `documents` arrays.',
    };
  }

  const now = new Date();
  const notebooks: SyNotebook[] = candidate.notebooks
    .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
    .map((n, idx) => ({
      id: typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `nb-import-${idx + 1}`,
      name: typeof n.name === 'string' && n.name.trim() ? n.name.trim() : `Notebook ${idx + 1}`,
      nameZh:
        typeof n.nameZh === 'string' && n.nameZh.trim()
          ? n.nameZh.trim()
          : typeof n.name === 'string' && n.name.trim()
            ? n.name.trim()
            : `笔记本 ${idx + 1}`,
      icon: typeof n.icon === 'string' && n.icon.trim() ? n.icon.trim() : '📘',
      color:
        typeof n.color === 'string' && n.color.startsWith('#')
          ? n.color
          : NOTEBOOK_COLORS[idx % NOTEBOOK_COLORS.length]!,
      description: typeof n.description === 'string' ? n.description : '',
      collapsed: Boolean(n.collapsed),
      sortOrder: typeof n.sortOrder === 'number' ? n.sortOrder : idx,
    }));

  if (notebooks.length === 0) {
    return { ok: false, error: 'Archive must include at least one notebook.' };
  }

  const validNbIds = new Set(notebooks.map((nb) => nb.id));
  const fallbackNbId = notebooks[0]!.id;

  const documents: SyDocument[] = candidate.documents
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .map((d, idx) => {
      const blocks = Array.isArray(d.blocks)
        ? d.blocks
            .map((b) => sanitizeBlock(b, now))
            .filter((b): b is SyBlock => b !== null)
        : [];
      const docId =
        typeof d.id === 'string' && isValidBlockId(d.id) ? d.id : generateBlockId(now);
      const nbId =
        typeof d.notebookId === 'string' && validNbIds.has(d.notebookId)
          ? d.notebookId
          : fallbackNbId;
      return {
        id: docId,
        notebookId: nbId,
        parentDocId: typeof d.parentDocId === 'string' ? d.parentDocId : null,
        title:
          typeof d.title === 'string' && d.title.trim()
            ? d.title.trim()
            : `Imported Note ${idx + 1}`,
        icon: typeof d.icon === 'string' && d.icon.trim() ? d.icon.trim() : '📄',
        tags: Array.isArray(d.tags)
          ? d.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [],
        blocks: blocks.length > 0 ? blocks : [createBlock({ type: 'paragraph', content: '', now })],
        createdAt: typeof d.createdAt === 'string' ? d.createdAt : now.toISOString(),
        updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : now.toISOString(),
      };
    });

  const rawSettings =
    candidate.settings && typeof candidate.settings === 'object'
      ? (candidate.settings as Record<string, unknown>)
      : {};

  return {
    ok: true,
    workspace: {
      version: 1,
      notebooks,
      documents,
      settings: {
        locale: rawSettings.locale === 'en' ? 'en' : 'zh',
        surfaceTheme: rawSettings.surfaceTheme === 'dark' ? 'dark' : 'light',
        followSystemTheme:
          typeof rawSettings.followSystemTheme === 'boolean'
            ? rawSettings.followSystemTheme
            : true,
        showBlockIds:
          typeof rawSettings.showBlockIds === 'boolean' ? rawSettings.showBlockIds : true,
        workspaceName:
          typeof rawSettings.workspaceName === 'string' && rawSettings.workspaceName.trim()
            ? rawSettings.workspaceName.trim()
            : 'SiYuan PKM Vault',
      },
    },
  };
}

function serializeBlockToMarkdown(block: SyBlock): string {
  const indentPrefix = '  '.repeat(Math.max(0, block.indent));
  const ialEntries = [`id="${block.id}"`];
  for (const [k, v] of Object.entries(block.attrs)) {
    ialEntries.push(`${k}="${v.replace(/"/g, '\\"')}"`);
  }
  const ial = `{: ${ialEntries.join(' ')}}`;

  let body: string;
  switch (block.type) {
    case 'heading': {
      const hashes = '#'.repeat(block.headingLevel ?? 2);
      body = `${hashes} ${block.content}`;
      break;
    }
    case 'todo': {
      body = `${indentPrefix}- [${block.checked ? 'x' : ' '}] ${block.content}`;
      break;
    }
    case 'callout': {
      const tone = (block.calloutTone ?? 'info').toUpperCase();
      body = `> [!${tone}]\n> ${block.content.replace(/\n/g, '\n> ')}`;
      break;
    }
    case 'code': {
      const lang = block.codeLang ?? 'text';
      body = `\`\`\`${lang}\n${block.content}\n\`\`\``;
      break;
    }
    case 'quote': {
      body = `> ${block.content.replace(/\n/g, '\n> ')}`;
      break;
    }
    case 'math': {
      body = `$$\n${block.content}\n$$`;
      break;
    }
    case 'paragraph':
    default: {
      body = `${indentPrefix}${block.content}`;
      break;
    }
  }

  return `${body}\n${ial}`;
}

/**
 * Exports a single document as SiYuan-flavored Markdown with YAML frontmatter and IAL Block IDs.
 */
export function exportDocumentMarkdown(doc: SyDocument, notebook?: SyNotebook): string {
  const frontmatter = [
    '---',
    `id: "${doc.id}"`,
    `title: "${doc.title.replace(/"/g, '\\"')}"`,
    `notebook: "${(notebook?.nameZh ?? notebook?.name ?? doc.notebookId).replace(/"/g, '\\"')}"`,
    `tags: [${doc.tags.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(', ')}]`,
    `created: "${doc.createdAt}"`,
    `updated: "${doc.updatedAt}"`,
    '---',
  ].join('\n');

  const body = doc.blocks.map(serializeBlockToMarkdown).join('\n\n');
  return `${frontmatter}\n\n${body}\n`;
}

/**
 * Exports the entire workspace as a multi-document Markdown + Frontmatter bundle.
 */
export function exportWorkspaceMarkdownBundle(workspace: SyWorkspace): string {
  const nbMap = new Map(workspace.notebooks.map((nb) => [nb.id, nb]));
  return workspace.documents
    .map((doc) => exportDocumentMarkdown(doc, nbMap.get(doc.notebookId)))
    .join('\n<!-- siyuan:doc-separator -->\n\n');
}

function parseIalLine(line: string): { id?: string; attrs: Record<string, string> } | null {
  const trimmed = line.trim();
  const m = trimmed.match(/^\{\:\s*(.+?)\s*\}$/);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  let id: string | undefined;
  const pairRegex = /([a-zA-Z0-9_-]+)="((?:\\"|[^"])*)"/g;
  let pair: RegExpExecArray | null;
  while ((pair = pairRegex.exec(m[1]!)) !== null) {
    const key = pair[1]!;
    const value = pair[2]!.replace(/\\"/g, '"');
    if (key === 'id') {
      id = value;
    } else {
      attrs[key] = value;
    }
  }
  return { id, attrs };
}

/**
 * Imports a Markdown + YAML Frontmatter document into typed SiYuan blocks, preserving
 * any valid SiYuan Block IDs found in `{: id="..." }` lines or generating fresh IDs.
 */
export function importMarkdownDocument(
  rawMarkdown: string,
  notebookId: string,
): { readonly ok: true; readonly document: SyDocument } | { readonly ok: false; readonly error: string } {
  const trimmed = rawMarkdown.trim();
  if (!trimmed) {
    return { ok: false, error: 'Markdown input is empty.' };
  }

  let docId = generateBlockId();
  let title = '';
  let tags: string[] = [];
  let body = trimmed;

  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const fmLines = fmMatch[1]!.split(/\r?\n/);
    for (const line of fmLines) {
      const colon = line.indexOf(':');
      if (colon <= 0) continue;
      const key = line.slice(0, colon).trim().toLowerCase();
      const rawVal = line.slice(colon + 1).trim();
      const unquoted = rawVal.replace(/^["']|["']$/g, '');
      if (key === 'id' && isValidBlockId(unquoted)) {
        docId = unquoted;
      } else if (key === 'title' && unquoted) {
        title = unquoted;
      } else if (key === 'tags') {
        const bracketMatch = rawVal.match(/^\[([\s\S]*)\]$/);
        if (bracketMatch) {
          tags = bracketMatch[1]!
            .split(',')
            .map((s) => s.trim().replace(/^["'#]+|["']+$/g, ''))
            .filter(Boolean);
        } else if (unquoted) {
          tags = unquoted
            .split(/[,\s]+/)
            .map((s) => s.replace(/^#+/, '').trim())
            .filter(Boolean);
        }
      }
    }
    body = fmMatch[2]!.trim();
  }

  const lines = body.split(/\r?\n/);
  const blocks: SyBlock[] = [];
  const now = new Date();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Check standalone IAL belonging to previous block
    const standaloneIal = parseIalLine(line);
    if (standaloneIal && blocks.length > 0) {
      const prev = blocks[blocks.length - 1]!;
      blocks[blocks.length - 1] = {
        ...prev,
        id: standaloneIal.id && isValidBlockId(standaloneIal.id) ? standaloneIal.id : prev.id,
        attrs: { ...prev.attrs, ...standaloneIal.attrs },
      };
      i += 1;
      continue;
    }

    // Fenced code block
    const codeMatch = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (codeMatch) {
      const lang = codeMatch[1]?.trim() || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        createBlock({
          type: 'code',
          codeLang: lang,
          content: codeLines.join('\n'),
          now,
        }),
      );
      continue;
    }

    // Math block $$...$$
    if (line.trim() === '$$') {
      const mathLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i]!.trim() !== '$$') {
        mathLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        createBlock({
          type: 'math',
          content: mathLines.join('\n').trim(),
          now,
        }),
      );
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      const text = headingMatch[2]!.trim();
      if (!title && level === 1) {
        title = text;
      }
      blocks.push(
        createBlock({
          type: 'heading',
          headingLevel: level,
          content: text,
          now,
        }),
      );
      i += 1;
      continue;
    }

    // Todo
    const todoMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (todoMatch) {
      const indent = Math.min(3, Math.floor(todoMatch[1]!.length / 2));
      blocks.push(
        createBlock({
          type: 'todo',
          indent,
          checked: todoMatch[2]!.toLowerCase() === 'x',
          content: todoMatch[3]!.trim(),
          now,
        }),
      );
      i += 1;
      continue;
    }

    // Callout `> [!INFO]` / `> [!TIP]` / `> [!WARN]` / `> [!NOTE]`
    const calloutMatch = line.match(/^>\s*\[!(INFO|TIP|WARN|WARNING|NOTE)\]\s*(.*)$/i);
    if (calloutMatch) {
      const rawTone = calloutMatch[1]!.toLowerCase();
      const calloutTone: CalloutTone =
        rawTone === 'warning' ? 'warn' : (rawTone as CalloutTone);
      const calloutLines: string[] = [];
      if (calloutMatch[2]?.trim()) calloutLines.push(calloutMatch[2].trim());
      i += 1;
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        calloutLines.push(lines[i]!.replace(/^>\s?/, '').trim());
        i += 1;
      }
      blocks.push(
        createBlock({
          type: 'callout',
          calloutTone,
          content: calloutLines.join('\n').trim(),
          now,
        }),
      );
      continue;
    }

    // Quote
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.replace(/^>\s?/, '').trim());
        i += 1;
      }
      blocks.push(
        createBlock({
          type: 'quote',
          content: quoteLines.join('\n').trim(),
          now,
        }),
      );
      continue;
    }

    // Paragraph (support leading 2-space indent)
    const indentMatch = line.match(/^(\s*)(.*)$/);
    const indent = Math.min(3, Math.floor((indentMatch?.[1]?.length ?? 0) / 2));
    const text = (indentMatch?.[2] ?? line).trim();
    blocks.push(
      createBlock({
        type: 'paragraph',
        indent,
        content: text,
        now,
      }),
    );
    i += 1;
  }

  const allTags = Array.from(
    new Set([
      ...tags,
      ...blocks.flatMap((b) => [...b.tags, ...extractInlineTags(b.content)]),
    ]),
  );

  const iso = now.toISOString();
  const doc: SyDocument = {
    id: docId,
    notebookId,
    parentDocId: null,
    title: title || 'Imported Markdown Note',
    icon: '📝',
    tags: allTags,
    blocks:
      blocks.length > 0
        ? blocks
        : [createBlock({ type: 'paragraph', content: body, now })],
    createdAt: iso,
    updatedAt: iso,
  };

  return { ok: true, document: doc };
}
