import { describe, expect, it } from 'vitest';
import {
  buildBlockIndex,
  extractBlockReferences,
  extractDocumentRelations,
  extractInlineTags,
  extractWikiLinks,
  generateBlockId,
  isValidBlockId,
  parseInlineTokens,
  resolveBlockReference,
  resolveWikiLink,
} from '@/core/blocks';
import {
  exportDocumentMarkdown,
  exportWorkspaceJson,
  exportWorkspaceMarkdownBundle,
  importMarkdownDocument,
  importWorkspaceJson,
} from '@/core/export';
import {
  collectFlashcardDeck,
  createFlashcardState,
  previewNextIntervals,
  scheduleFlashcard,
} from '@/core/flashcards';
import { buildKnowledgeGraph } from '@/core/graph';
import { executeBlockQuery, parseBlockQuery } from '@/core/query';
import { createSeedWorkspace } from '@/core/seed';

describe('SiYuan Block ID & Inline Reference Parsing', () => {
  it('generates and validates canonical SiYuan Block IDs (YYYYMMDDHHmmss-xxxxxxx)', () => {
    const fixedDate = new Date(2026, 3, 18, 10, 20, 30);
    const id1 = generateBlockId(fixedDate);
    const id2 = generateBlockId(fixedDate);
    expect(id1).toMatch(/^20260418102030-[a-z0-9]{7}$/);
    expect(isValidBlockId(id1)).toBe(true);
    expect(id1).not.toBe(id2);

    expect(isValidBlockId('20260418102030-a1b2c3d')).toBe(true);
    expect(isValidBlockId('invalid-id')).toBe(false);
    expect(isValidBlockId('20260418-a1b2c3d')).toBe(false);
    expect(isValidBlockId('20260418102030-ABCDEFG')).toBe(false);
  });

  it('extracts ((block-id "anchor")), [[Wiki Links]], and inline #tags accurately', () => {
    const sample =
      'See ((20260418100502-eng0002 "Local-First Storage")) and ((20260418100102-b2c3d4e)) plus [[DDIA Study Notes|DDIA]] and [[FSRS 间隔重复与卡片复习 · Spaced Flashcards]] #architecture #知识库 color #d23f31';

    const refs = extractBlockReferences(sample);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({
      blockId: '20260418100502-eng0002',
      anchor: 'Local-First Storage',
    });
    expect(refs[1]).toMatchObject({
      blockId: '20260418100102-b2c3d4e',
      anchor: '20260418100102-b2c3d4e',
    });

    const wikis = extractWikiLinks(sample);
    expect(wikis).toHaveLength(2);
    expect(wikis[0]).toMatchObject({ targetTitle: 'DDIA Study Notes', alias: 'DDIA' });
    expect(wikis[1]?.targetTitle).toBe('FSRS 间隔重复与卡片复习 · Spaced Flashcards');

    const tags = extractInlineTags(sample);
    expect(tags).toEqual(['architecture', '知识库']);

    const tokens = parseInlineTokens(sample);
    expect(tokens.some((t) => t.kind === 'block-ref' && t.blockId === '20260418100502-eng0002')).toBe(true);
    expect(tokens.some((t) => t.kind === 'wiki-link' && t.alias === 'DDIA')).toBe(true);
    expect(tokens.some((t) => t.kind === 'tag' && t.tag === 'architecture')).toBe(true);
  });

  it('resolves incoming backlinks, outgoing references, and outline across the 10 seeded documents', () => {
    const seed = createSeedWorkspace();
    expect(seed.notebooks).toHaveLength(3);
    expect(seed.documents).toHaveLength(10);

    const index = buildBlockIndex(seed);
    const resolvedRef = resolveBlockReference(index, '20260418100502-eng0002');
    expect(resolvedRef?.docId).toBe('20260418100500-engloc5');
    expect(resolvedRef?.snippet).toContain('本地优先软件');

    const resolvedWiki = resolveWikiLink(index, 'Local-First Architecture');
    expect(resolvedWiki?.docId).toBe('20260418100500-engloc5');

    const hubRelations = extractDocumentRelations(seed, '20260418100100-pkmhub1', index);
    expect(hubRelations.outline).toHaveLength(1);
    expect(hubRelations.outgoing.some((o) => o.kind === 'block-ref' && o.resolved)).toBe(true);
    expect(hubRelations.outgoing.some((o) => o.kind === 'wiki-link' && o.resolved)).toBe(true);
    expect(hubRelations.incoming.length).toBeGreaterThanOrEqual(3);
    expect(hubRelations.incoming.some((i) => i.kind === 'block-ref')).toBe(true);
    expect(hubRelations.incoming.some((i) => i.kind === 'wiki-link')).toBe(true);
  });
});

describe('SiYuan Knowledge Graph, Block Query Studio & FSRS Flashcards', () => {
  it('builds knowledge graph nodes colored by notebook and directed edges for block refs and wiki links', () => {
    const seed = createSeedWorkspace();
    const graph = buildKnowledgeGraph(seed);

    expect(graph.nodes).toHaveLength(10);
    expect(graph.edges.length).toBeGreaterThanOrEqual(12);
    expect(graph.totalBlockRefs).toBeGreaterThanOrEqual(5);
    expect(graph.totalWikiLinks).toBeGreaterThanOrEqual(10);
    expect(graph.edges.some((e) => e.kind === 'block-ref')).toBe(true);
    expect(graph.edges.some((e) => e.kind === 'wiki-link')).toBe(true);

    // Notebook filter narrows graph cleanly
    const engOnly = buildKnowledgeGraph(seed, { notebookId: 'nb-eng' });
    expect(engOnly.nodes).toHaveLength(3);
    expect(engOnly.nodes.every((n) => n.notebookId === 'nb-eng' && n.color === '#2563eb')).toBe(true);
  });

  it('executes SQL-like block queries (type:todo status:open, #architecture, notebook, attr, has:flashcard)', () => {
    const seed = createSeedWorkspace();

    const openTodos = executeBlockQuery(seed, 'type:todo status:open');
    expect(openTodos.hits.length).toBeGreaterThanOrEqual(4);
    expect(openTodos.hits.every((h) => h.block.type === 'todo' && !h.block.checked)).toBe(true);
    expect(openTodos.parsed.sqlPreview).toContain("type = 'todo'");
    expect(openTodos.parsed.sqlPreview).toContain('checked = 0');

    const archHits = executeBlockQuery(seed, '#architecture');
    expect(archHits.hits.length).toBeGreaterThanOrEqual(6);

    const engFlashcards = executeBlockQuery(seed, 'notebook:engineering has:flashcard');
    expect(engFlashcards.hits.length).toBeGreaterThanOrEqual(2);
    expect(engFlashcards.hits.every((h) => h.doc.notebookId === 'nb-eng')).toBe(true);

    const highPriority = executeBlockQuery(seed, 'attr:priority=high');
    expect(highPriority.hits.length).toBeGreaterThanOrEqual(3);

    const parsed = parseBlockQuery('type:code has:ref "storage"');
    expect(parsed.types).toEqual(['code']);
    expect(parsed.hasRef).toBe(true);
    expect(parsed.textTerms).toEqual(['storage']);
  });

  it('schedules FSRS flashcards across Again / Hard / Good / Easy and tracks deck status', () => {
    const now = new Date('2026-04-18T12:00:00.000Z');
    const card = createFlashcardState('What is a SiYuan Block ID?', 'YYYYMMDDHHmmss-xxxxxxx', now);

    const previews = previewNextIntervals(card, 'en', now);
    expect(previews.again).toBe('10m');
    expect(previews.hard).toBe('1d');
    expect(previews.good).toBe('3d');
    expect(previews.easy).toBe('6d');

    const afterGood = scheduleFlashcard(card, 'good', now);
    expect(afterGood.reps).toBe(1);
    expect(afterGood.intervalDays).toBe(3);
    expect(Date.parse(afterGood.dueAt)).toBeGreaterThan(now.getTime());

    const afterSecondGood = scheduleFlashcard(afterGood, 'good', new Date(afterGood.dueAt));
    expect(afterSecondGood.reps).toBe(2);
    expect(afterSecondGood.intervalDays).toBeGreaterThan(afterGood.intervalDays);

    const afterAgain = scheduleFlashcard(afterSecondGood, 'again', new Date(afterSecondGood.dueAt));
    expect(afterAgain.reps).toBe(0);
    expect(afterAgain.lapses).toBe(1);
    expect(afterAgain.intervalDays).toBeLessThan(0.05);

    const seed = createSeedWorkspace();
    const deck = collectFlashcardDeck(seed);
    expect(deck.all.length).toBeGreaterThanOrEqual(6);
    expect(deck.due.length).toBeGreaterThanOrEqual(5);
    expect(deck.mastered.length).toBeGreaterThanOrEqual(1);
  });
});

describe('SiYuan Offline JSON & Markdown Portability', () => {
  it('round-trips full SiYuan JSON Workspace Archive and rejects malformed payloads', () => {
    const seed = createSeedWorkspace();
    const json = exportWorkspaceJson(seed);
    expect(json).toContain('"format": "siyuan-nimi-workspace"');

    const imported = importWorkspaceJson(json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.workspace.notebooks).toHaveLength(3);
      expect(imported.workspace.documents).toHaveLength(10);
      expect(imported.workspace.documents[0]?.blocks[0]?.id).toBe(
        seed.documents[0]?.blocks[0]?.id,
      );
    }

    expect(importWorkspaceJson('not-json').ok).toBe(false);
    expect(importWorkspaceJson('{"notebooks":[]}').ok).toBe(false);
  });

  it('exports and imports Markdown + Frontmatter preserving typed blocks and SiYuan IAL Block IDs', () => {
    const seed = createSeedWorkspace();
    const doc = seed.documents[4]!; // Local-First Architecture (has heading, paragraph, code, callout, todo)
    const nb = seed.notebooks.find((n) => n.id === doc.notebookId);

    const md = exportDocumentMarkdown(doc, nb);
    expect(md).toContain('---');
    expect(md).toContain(`id: "${doc.id}"`);
    expect(md).toContain('{: id="20260418100502-eng0002"');
    expect(md).toContain('```typescript');
    expect(md).toContain('> [!WARN]');
    expect(md).toContain('- [ ] ');

    const bundle = exportWorkspaceMarkdownBundle(seed);
    expect(bundle).toContain('<!-- siyuan:doc-separator -->');

    const parsed = importMarkdownDocument(md, 'nb-eng');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.id).toBe(doc.id);
      expect(parsed.document.title).toBe(doc.title);
      expect(parsed.document.blocks.some((b) => b.id === '20260418100502-eng0002')).toBe(true);
      expect(parsed.document.blocks.some((b) => b.type === 'code')).toBe(true);
      expect(parsed.document.blocks.some((b) => b.type === 'callout')).toBe(true);
      expect(parsed.document.blocks.some((b) => b.type === 'todo')).toBe(true);
    }

    expect(importMarkdownDocument('   ', 'nb-pkm').ok).toBe(false);
  });
});
