import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import { createBlock, generateBlockId } from '@/core/blocks';
import { createFlashcardState } from '@/core/flashcards';
import type {
  AppLocale,
  CalloutTone,
  SyBlock,
  SyBlockType,
  SyDocument,
  SyWorkspace,
} from '@/core/types';
import { SIYUAN_AI_MAX_TOKENS } from './runtime';

export { SIYUAN_AI_MAX_TOKENS };

export type SynthesizerMode = 'synthesize-note' | 'extract-flashcards';

export const SAMPLE_NOTE_PROMPTS: Record<AppLocale, string> = {
  zh: '结合我的现有知识库，合成一篇关于「本地优先块级 PKM 与 FSRS 间隔复习协同体系」的双链卡片盒永久笔记，请用真实的 ((块ID "锚文本")) 与 [[笔记标题]] 连接现有文档，并附上 2 张高质量闪卡与一条行动待办。',
  en: 'Synthesize an evergreen Zettelkasten note on combining Local-First Block PKM with FSRS Spaced Repetition, explicitly linking to my existing documents using real ((block-id "anchor")) citations and [[Wiki Links]], plus 2 high-retention Q&A flashcards and one actionable to-do.',
};

export const SAMPLE_FLASHCARD_PROMPTS: Record<AppLocale, string> = {
  zh: '从当前打开的文档中提炼 3-4 张聚焦单一概念的 FSRS 间隔复习闪卡，问题清晰、答案精炼，并保留回链到原文档关键块 ID 的引用。',
  en: 'Extract 3-4 atomic FSRS flashcards from the active document with crisp prompts, concise answers, and backlinks to the source Block IDs.',
};

export interface SynthesizedBlockSpec {
  readonly type: SyBlockType;
  readonly content: string;
  readonly headingLevel?: 1 | 2 | 3;
  readonly calloutTone?: CalloutTone;
  readonly codeLang?: string;
  readonly checked?: boolean;
  readonly indent?: number;
}

export interface SynthesizedFlashcardSpec {
  readonly front: string;
  readonly back: string;
  readonly sourceBlockId?: string;
}

export interface SynthesizedNoteDraft {
  readonly title: string;
  readonly notebookId: string;
  readonly icon: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly blocks: readonly SynthesizedBlockSpec[];
  readonly flashcards: readonly SynthesizedFlashcardSpec[];
}

export interface ParsedSynthesisResult {
  readonly valid: boolean;
  readonly draft: SynthesizedNoteDraft | null;
  readonly errorSummary: string | null;
}

const VALID_BLOCK_TYPES = new Set<SyBlockType>([
  'heading',
  'paragraph',
  'callout',
  'todo',
  'code',
  'quote',
  'math',
]);

/**
 * Extracts a JSON object payload from fenced ```json blocks or mixed prose output.
 */
export function extractFencedJson(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner && inner.startsWith('{') && inner.endsWith('}')) {
      return inner;
    }
  }
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner) {
      const first = inner.indexOf('{');
      const last = inner.lastIndexOf('}');
      if (first !== -1 && last > first) {
        return inner.slice(first, last + 1);
      }
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

/**
 * Repairs unescaped literal control characters inside JSON string literals.
 */
function repairControlCharsInJsonStrings(jsonText: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < jsonText.length; i += 1) {
    const ch = jsonText[i]!;
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  return out;
}

function parseJsonObjectLenient(rawText: string): Record<string, unknown> | null {
  const candidates: string[] = [];
  const extracted = extractFencedJson(rawText);
  if (extracted) {
    candidates.push(extracted);
    candidates.push(repairControlCharsInJsonStrings(extracted));
  }
  const trimmed = rawText.trim();
  if (trimmed && trimmed !== extracted) {
    candidates.push(trimmed);
    candidates.push(repairControlCharsInJsonStrings(trimmed));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Builds messages for Synthesize Interlinked Zettelkasten Note grounded in the user's
 * real notebooks, document titles, and sample SiYuan Block IDs.
 */
export function buildSynthesizeNoteMessages(
  userPrompt: string,
  workspace: SyWorkspace,
  preferredNotebookId?: string,
): readonly NimiLocalAppTextMessage[] {
  const notebooksContext = workspace.notebooks.map((nb) => ({
    id: nb.id,
    name: nb.name,
    nameZh: nb.nameZh,
  }));

  const docsContext = workspace.documents.slice(0, 12).map((doc) => {
    const anchorBlock =
      doc.blocks.find((b) => b.type === 'paragraph' || b.type === 'quote' || b.type === 'callout') ??
      doc.blocks[0];
    return {
      docId: doc.id,
      notebookId: doc.notebookId,
      title: doc.title,
      tags: doc.tags,
      sampleBlockId: anchorBlock?.id ?? doc.id,
      sampleBlockSnippet: (anchorBlock?.content ?? '').slice(0, 110),
    };
  });

  const systemPrompt = [
    'You are the SiYuan (思源笔记) AI Knowledge Graph & Zettelkasten Note Synthesizer.',
    'Generate a structured, interlinked permanent block note matching the user language (Chinese, English, or bilingual).',
    'Ground links in the provided existing document titles and Block IDs so backlinks and the Knowledge Graph connect naturally.',
    'Use SiYuan inline syntax inside block content: `((exact-block-id "anchor text"))` for block citations and `[[Exact Existing Document Title]]` for wiki links.',
    'Return ONLY a strict ```json``` fenced block matching this exact JSON object schema:',
    '{',
    '  "title": "Evergreen Zettelkasten Note Title",',
    '  "notebookId": "nb-pkm",',
    '  "icon": "🧩",',
    '  "summary": "1 concise sentence summarizing the synthesized note and its connections.",',
    '  "tags": ["pkm", "zettelkasten", "architecture"],',
    '  "blocks": [',
    '    { "type": "heading", "headingLevel": 2, "content": "Section Heading" },',
    '    { "type": "paragraph", "content": "Insight citing ((20260418100102-b2c3d4e \\"Block PKM\\")) and [[Exact Existing Document Title]] #pkm" },',
    '    { "type": "callout", "calloutTone": "tip", "content": "Key takeaway" },',
    '    { "type": "todo", "checked": false, "content": "Concrete next step" }',
    '  ],',
    '  "flashcards": [',
    '    { "front": "Focused recall question?", "back": "Concise, high-retention answer." }',
    '  ]',
    '}',
    '',
    'Rules:',
    '- Allowed block types: heading, paragraph, callout, todo, code, quote, math.',
    '- Include at least 4 typed blocks and at least 2 real links (`[[...]]` or `((...))`) to the existing vault context.',
    '- Escape newlines inside JSON strings as \\n.',
  ].join('\n');

  const userMessage = [
    `Synthesis Request:\n${userPrompt.trim()}`,
    '',
    `Preferred Target Notebook ID: ${preferredNotebookId || workspace.notebooks[0]?.id || 'nb-pkm'}`,
    '',
    `Existing Vault Context:\n${JSON.stringify(
      {
        locale: workspace.settings.locale,
        notebooks: notebooksContext,
        existingDocuments: docsContext,
      },
      null,
      2,
    )}`,
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userMessage },
  ];
}

/**
 * Builds messages for Extract Flashcards from Active Doc.
 */
export function buildExtractFlashcardsMessages(
  activeDoc: SyDocument,
  extraGuidance: string,
  workspace: SyWorkspace,
): readonly NimiLocalAppTextMessage[] {
  const docBlocks = activeDoc.blocks.slice(0, 20).map((b) => ({
    blockId: b.id,
    type: b.type,
    content: b.content.slice(0, 280),
  }));

  const systemPrompt = [
    'You are the SiYuan Riff / FSRS Flashcard Extractor.',
    'Extract high-retention spaced-repetition Q&A flashcards from the active document and wrap them into a concise Flashcard Review Note that cites the source document and Block IDs.',
    'Return ONLY a strict ```json``` fenced block with this JSON schema:',
    '{',
    '  "title": "Flashcards · <Active Doc Topic>",',
    '  "notebookId": "<active doc notebookId>",',
    '  "icon": "🃏",',
    '  "summary": "1 concise sentence summarizing the extracted flashcard deck.",',
    '  "tags": ["flashcards", "fsrs"],',
    '  "blocks": [',
    '    { "type": "heading", "headingLevel": 2, "content": "Deck Overview" },',
    '    { "type": "paragraph", "content": "Extracted from [[Exact Active Doc Title]] citing ((source-block-id \\"key concept\\"))." }',
    '  ],',
    '  "flashcards": [',
    '    { "front": "Question 1?", "back": "Concise answer 1", "sourceBlockId": "20260418100102-b2c3d4e" }',
    '  ]',
    '}',
    'Include 2-5 atomic flashcards. Escape newlines as \\n.',
  ].join('\n');

  const userMessage = [
    `Active Document:\n${JSON.stringify(
      {
        docId: activeDoc.id,
        notebookId: activeDoc.notebookId,
        title: activeDoc.title,
        tags: activeDoc.tags,
        blocks: docBlocks,
      },
      null,
      2,
    )}`,
    '',
    `Extraction Guidance:\n${extraGuidance.trim() || 'Extract 3-4 atomic FSRS flashcards with clear prompts and concise answers.'}`,
    `Preferred Locale: ${workspace.settings.locale}`,
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userMessage },
  ];
}

function resolveNotebookId(
  raw: unknown,
  workspace: SyWorkspace,
  fallbackNotebookId?: string,
): string {
  const validFallback =
    fallbackNotebookId && workspace.notebooks.some((n) => n.id === fallbackNotebookId)
      ? fallbackNotebookId
      : workspace.notebooks[0]?.id ?? 'nb-pkm';

  if (typeof raw !== 'string' || !raw.trim()) return validFallback;
  const needle = raw.trim().toLowerCase();
  const matched = workspace.notebooks.find(
    (n) =>
      n.id.toLowerCase() === needle ||
      n.name.toLowerCase() === needle ||
      n.nameZh.toLowerCase() === needle,
  );
  return matched?.id ?? validFallback;
}

/**
 * Parses and validates the AI Knowledge Synthesizer JSON response into a structured note draft.
 */
export function parseSynthesizedNote(
  rawText: string,
  workspace: SyWorkspace,
  options: { readonly fallbackNotebookId?: string; readonly activeDoc?: SyDocument | null } = {},
): ParsedSynthesisResult {
  const obj = parseJsonObjectLenient(rawText);
  if (!obj) {
    return {
      valid: false,
      draft: null,
      errorSummary:
        'Could not locate a valid structured JSON note in the AI response. Please retry.',
    };
  }

  const rawTitle = typeof obj.title === 'string' ? obj.title.trim() : '';
  const rawBlocks = Array.isArray(obj.blocks) ? obj.blocks : [];
  const rawFlashcards = Array.isArray(obj.flashcards)
    ? obj.flashcards
    : Array.isArray(obj.cards)
      ? obj.cards
      : [];

  const blocks: SynthesizedBlockSpec[] = [];
  for (const item of rawBlocks) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const content = typeof b.content === 'string' ? b.content.trim() : '';
    if (!content) continue;
    const rawType = typeof b.type === 'string' ? b.type.trim().toLowerCase() : 'paragraph';
    const type: SyBlockType = VALID_BLOCK_TYPES.has(rawType as SyBlockType)
      ? (rawType as SyBlockType)
      : 'paragraph';
    const headingLevel =
      b.headingLevel === 1 || b.headingLevel === 2 || b.headingLevel === 3
        ? b.headingLevel
        : undefined;
    const calloutTone =
      b.calloutTone === 'info' ||
      b.calloutTone === 'tip' ||
      b.calloutTone === 'warn' ||
      b.calloutTone === 'note'
        ? b.calloutTone
        : undefined;
    blocks.push({
      type,
      content,
      ...(headingLevel ? { headingLevel } : {}),
      ...(calloutTone ? { calloutTone } : {}),
      ...(typeof b.codeLang === 'string' && b.codeLang.trim()
        ? { codeLang: b.codeLang.trim() }
        : {}),
      ...(typeof b.checked === 'boolean' ? { checked: b.checked } : {}),
      ...(typeof b.indent === 'number' && Number.isFinite(b.indent)
        ? { indent: Math.max(0, Math.min(3, Math.floor(b.indent))) }
        : {}),
    });
  }

  const flashcards: SynthesizedFlashcardSpec[] = [];
  for (const item of rawFlashcards) {
    if (!item || typeof item !== 'object') continue;
    const fc = item as Record<string, unknown>;
    const front =
      typeof fc.front === 'string'
        ? fc.front.trim()
        : typeof fc.question === 'string'
          ? fc.question.trim()
          : '';
    const back =
      typeof fc.back === 'string'
        ? fc.back.trim()
        : typeof fc.answer === 'string'
          ? fc.answer.trim()
          : '';
    if (!front || !back) continue;
    flashcards.push({
      front,
      back,
      ...(typeof fc.sourceBlockId === 'string' && fc.sourceBlockId.trim()
        ? { sourceBlockId: fc.sourceBlockId.trim() }
        : {}),
    });
  }

  const title =
    rawTitle ||
    (options.activeDoc && flashcards.length > 0
      ? `闪卡提炼 · Flashcards: ${options.activeDoc.title.split('·')[0]?.trim()}`
      : '');

  if (!title || (blocks.length === 0 && flashcards.length === 0)) {
    return {
      valid: false,
      draft: null,
      errorSummary:
        'The synthesized JSON must include a non-empty `title` and at least one block or flashcard.',
    };
  }

  const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
  const tags = Array.from(
    new Set(
      rawTags
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().replace(/^#+/, ''))
        .filter((t) => t.length > 0 && t.length <= 32),
    ),
  ).slice(0, 8);

  const notebookId = resolveNotebookId(
    obj.notebookId ?? obj.notebook,
    workspace,
    options.fallbackNotebookId ?? options.activeDoc?.notebookId,
  );
  const icon = typeof obj.icon === 'string' && obj.icon.trim() ? obj.icon.trim() : '🧩';
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : blocks[0]?.content.slice(0, 140) || title;

  return {
    valid: true,
    draft: {
      title,
      notebookId,
      icon,
      summary,
      tags: tags.length > 0 ? tags : ['zettelkasten'],
      blocks,
      flashcards,
    },
    errorSummary: null,
  };
}

/**
 * Converts a parsed AI SynthesizedNoteDraft into a complete SiYuan document
 * with valid Block IDs, typed blocks, and ready-to-review FSRS flashcards.
 */
export function createDocumentFromSynthesizedNote(
  draft: SynthesizedNoteDraft,
  options: { readonly targetNotebookId?: string; readonly now?: Date } = {},
): SyDocument {
  const now = options.now ?? new Date();
  const iso = now.toISOString();

  const blocks: SyBlock[] = draft.blocks.map((spec) =>
    createBlock({
      type: spec.type,
      content: spec.content,
      headingLevel: spec.headingLevel,
      calloutTone: spec.calloutTone,
      codeLang: spec.codeLang,
      checked: spec.checked,
      indent: spec.indent,
      now,
    }),
  );

  // Append each synthesized flashcard as an addressable callout block with FSRS state
  if (draft.flashcards.length > 0) {
    blocks.push(
      createBlock({
        type: 'heading',
        headingLevel: 2,
        content: 'FSRS 复习闪卡 · Synthesized Flashcards',
        now,
      }),
    );
    for (const fc of draft.flashcards) {
      const refSuffix = fc.sourceBlockId ? ` ((${fc.sourceBlockId} "source"))` : '';
      blocks.push(
        createBlock({
          type: 'callout',
          calloutTone: 'note',
          content: `Q: ${fc.front}\nA: ${fc.back}${refSuffix}`,
          tags: ['flashcard'],
          attrs: { 'custom-riff-card': 'true' },
          flashcard: createFlashcardState(fc.front, fc.back, now),
          now,
        }),
      );
    }
  }

  return {
    id: generateBlockId(now),
    notebookId: options.targetNotebookId || draft.notebookId,
    parentDocId: null,
    title: draft.title,
    icon: draft.icon,
    tags: [...draft.tags],
    blocks:
      blocks.length > 0
        ? blocks
        : [createBlock({ type: 'paragraph', content: draft.summary, now })],
    createdAt: iso,
    updatedAt: iso,
  };
}
