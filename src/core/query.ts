import {
  extractBlockReferences,
  extractInlineTags,
  extractWikiLinks,
} from './blocks';
import type { SyBlock, SyBlockType, SyDocument, SyNotebook, SyWorkspace } from './types';

export interface ParsedBlockQuery {
  readonly raw: string;
  readonly types: readonly SyBlockType[];
  readonly status?: 'open' | 'done';
  readonly notebooks: readonly string[];
  readonly tags: readonly string[];
  readonly attrs: readonly { readonly key: string; readonly value?: string }[];
  readonly hasRef: boolean;
  readonly hasFlashcard: boolean;
  readonly hasAttr: boolean;
  readonly idPrefix?: string;
  readonly textTerms: readonly string[];
  readonly sqlPreview: string;
}

export interface BlockQueryHit {
  readonly block: SyBlock;
  readonly doc: SyDocument;
  readonly notebook: SyNotebook | undefined;
  readonly matchedTags: readonly string[];
}

export interface BlockQueryResult {
  readonly parsed: ParsedBlockQuery;
  readonly hits: readonly BlockQueryHit[];
  readonly totalBlocksScanned: number;
}

const VALID_TYPES = new Set<SyBlockType>([
  'heading',
  'paragraph',
  'callout',
  'todo',
  'code',
  'quote',
  'math',
]);

function tokenizeQueryString(raw: string): string[] {
  const tokens: string[] = [];
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const val = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (val) tokens.push(val);
  }
  return tokens;
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

/**
 * Parses SiYuan-style block filter queries (`type:todo status:open`, `#architecture`,
 * `notebook:engineering`, `attr:priority=high`, `has:flashcard`, `has:ref`, free text).
 */
export function parseBlockQuery(rawQuery: string): ParsedBlockQuery {
  const trimmed = rawQuery.trim();
  const tokens = tokenizeQueryString(trimmed);

  const types: SyBlockType[] = [];
  let status: 'open' | 'done' | undefined;
  const notebooks: string[] = [];
  const tags: string[] = [];
  const attrs: { key: string; value?: string }[] = [];
  let hasRef = false;
  let hasFlashcard = false;
  let hasAttr = false;
  let idPrefix: string | undefined;
  const textTerms: string[] = [];

  for (const token of tokens) {
    if (token.startsWith('#') && token.length > 1) {
      tags.push(token.slice(1).toLowerCase());
      continue;
    }

    const colonIdx = token.indexOf(':');
    if (colonIdx > 0) {
      const key = token.slice(0, colonIdx).toLowerCase();
      const val = token.slice(colonIdx + 1).trim();
      const valLower = val.toLowerCase();

      if (key === 'type' && VALID_TYPES.has(valLower as SyBlockType)) {
        types.push(valLower as SyBlockType);
        continue;
      }
      if (key === 'status' && (valLower === 'open' || valLower === 'done')) {
        status = valLower;
        continue;
      }
      if ((key === 'notebook' || key === 'box' || key === 'nb') && valLower) {
        notebooks.push(valLower);
        continue;
      }
      if (key === 'tag' && valLower) {
        tags.push(valLower.replace(/^#/, ''));
        continue;
      }
      if (key === 'attr' && val) {
        const eqIdx = val.indexOf('=');
        if (eqIdx > 0) {
          attrs.push({
            key: val.slice(0, eqIdx).trim().toLowerCase(),
            value: val.slice(eqIdx + 1).trim().toLowerCase(),
          });
        } else {
          attrs.push({ key: valLower });
        }
        continue;
      }
      if (key === 'has') {
        if (valLower === 'ref' || valLower === 'link') {
          hasRef = true;
          continue;
        }
        if (valLower === 'flashcard' || valLower === 'card') {
          hasFlashcard = true;
          continue;
        }
        if (valLower === 'attr') {
          hasAttr = true;
          continue;
        }
      }
      if (key === 'id' && valLower) {
        idPrefix = valLower;
        continue;
      }
    }

    textTerms.push(token.toLowerCase());
  }

  const clauses: string[] = [];
  if (types.length === 1) {
    clauses.push(`type = '${types[0]}'`);
  } else if (types.length > 1) {
    clauses.push(`type IN (${types.map((t) => `'${t}'`).join(', ')})`);
  }
  if (status) {
    clauses.push(`checked = ${status === 'done' ? 1 : 0}`);
  }
  for (const nb of notebooks) {
    clauses.push(`box LIKE '%${escapeSqlLiteral(nb)}%'`);
  }
  for (const tag of tags) {
    clauses.push(`tag LIKE '%#${escapeSqlLiteral(tag)}#%'`);
  }
  for (const attr of attrs) {
    if (attr.value !== undefined) {
      clauses.push(`ial LIKE '%${escapeSqlLiteral(attr.key)}="${escapeSqlLiteral(attr.value)}"%'`);
    } else {
      clauses.push(`ial LIKE '%${escapeSqlLiteral(attr.key)}=%'`);
    }
  }
  if (hasRef) clauses.push(`id IN (SELECT block_id FROM refs)`);
  if (hasFlashcard) clauses.push(`ial LIKE '%custom-riff-decks%'`);
  if (hasAttr) clauses.push(`ial != ''`);
  if (idPrefix) clauses.push(`id LIKE '${escapeSqlLiteral(idPrefix)}%'`);
  for (const term of textTerms) {
    clauses.push(`content LIKE '%${escapeSqlLiteral(term)}%'`);
  }

  const sqlPreview =
    clauses.length > 0
      ? `SELECT id, box, type, content FROM blocks WHERE ${clauses.join(' AND ')} ORDER BY updated DESC LIMIT 100;`
      : `SELECT id, box, type, content FROM blocks ORDER BY updated DESC LIMIT 100;`;

  return {
    raw: rawQuery,
    types,
    status,
    notebooks,
    tags,
    attrs,
    hasRef,
    hasFlashcard,
    hasAttr,
    idPrefix,
    textTerms,
    sqlPreview,
  };
}

/**
 * Executes a parsed SQL-like block query across every notebook and document in the workspace.
 */
export function executeBlockQuery(
  workspace: SyWorkspace,
  rawQuery: string,
): BlockQueryResult {
  const parsed = parseBlockQuery(rawQuery);
  const nbMap = new Map(workspace.notebooks.map((nb) => [nb.id, nb]));

  const hits: BlockQueryHit[] = [];
  let totalBlocksScanned = 0;

  for (const doc of workspace.documents) {
    const notebook = nbMap.get(doc.notebookId);

    // Notebook filter check
    if (parsed.notebooks.length > 0) {
      const nbHaystack = [
        doc.notebookId,
        notebook?.name ?? '',
        notebook?.nameZh ?? '',
      ]
        .join(' ')
        .toLowerCase();
      const nbMatch = parsed.notebooks.some((n) => nbHaystack.includes(n));
      if (!nbMatch) {
        totalBlocksScanned += doc.blocks.length;
        continue;
      }
    }

    const docTagsLower = doc.tags.map((t) => t.toLowerCase());

    for (const block of doc.blocks) {
      totalBlocksScanned += 1;

      if (parsed.types.length > 0 && !parsed.types.includes(block.type)) {
        continue;
      }

      if (parsed.status) {
        if (block.type !== 'todo') continue;
        const isDone = Boolean(block.checked);
        if (parsed.status === 'open' && isDone) continue;
        if (parsed.status === 'done' && !isDone) continue;
      }

      if (parsed.idPrefix && !block.id.toLowerCase().startsWith(parsed.idPrefix)) {
        continue;
      }

      const inlineTags = extractInlineTags(block.content);
      const allBlockTags = Array.from(new Set([...block.tags, ...inlineTags]));
      const combinedTagsLower = new Set([
        ...docTagsLower,
        ...allBlockTags.map((t) => t.toLowerCase()),
      ]);

      if (parsed.tags.length > 0) {
        const allMatched = parsed.tags.every(
          (wanted) =>
            combinedTagsLower.has(wanted) ||
            [...combinedTagsLower].some((t) => t.includes(wanted)),
        );
        if (!allMatched) continue;
      }

      if (parsed.attrs.length > 0) {
        const attrEntries = Object.entries(block.attrs).map(([k, v]) => [
          k.toLowerCase(),
          v.toLowerCase(),
        ]);
        const attrMatch = parsed.attrs.every((want) =>
          attrEntries.some(
            ([k, v]) =>
              (k === want.key || k.includes(want.key)) &&
              (want.value === undefined || v.includes(want.value)),
          ),
        );
        if (!attrMatch) continue;
      }

      if (parsed.hasAttr && Object.keys(block.attrs).length === 0) {
        continue;
      }

      if (parsed.hasFlashcard && !block.flashcard?.enabled) {
        continue;
      }

      if (parsed.hasRef) {
        const hasRefs =
          extractBlockReferences(block.content).length > 0 ||
          extractWikiLinks(block.content).length > 0;
        if (!hasRefs) continue;
      }

      if (parsed.textTerms.length > 0) {
        const haystack = [
          block.content,
          doc.title,
          block.id,
          ...Object.values(block.attrs),
          ...allBlockTags,
        ]
          .join(' ')
          .toLowerCase();
        if (!parsed.textTerms.every((term) => haystack.includes(term))) {
          continue;
        }
      }

      hits.push({
        block,
        doc,
        notebook,
        matchedTags: allBlockTags,
      });
    }
  }

  return {
    parsed,
    hits,
    totalBlocksScanned,
  };
}

export const QUERY_PRESETS: readonly {
  readonly labelEn: string;
  readonly labelZh: string;
  readonly query: string;
}[] = [
  { labelEn: 'Open To-dos', labelZh: '未完成待办', query: 'type:todo status:open' },
  { labelEn: '#architecture', labelZh: '#architecture', query: '#architecture' },
  { labelEn: 'Flashcards', labelZh: '闪卡块', query: 'has:flashcard' },
  { labelEn: 'Linked Blocks', labelZh: '含引用/双链', query: 'has:ref' },
  { labelEn: 'Callouts', labelZh: '提示框', query: 'type:callout' },
  { labelEn: 'Code Snippets', labelZh: '代码块', query: 'type:code' },
  { labelEn: 'Engineering', labelZh: '工程笔记', query: 'notebook:engineering' },
];
