import type { FlashcardState, SyBlock, SyDocument, SyNotebook, SyWorkspace } from './types';

function makeDueCard(
  front: string,
  back: string,
  opts: {
    readonly dueOffsetHours?: number;
    readonly reps?: number;
    readonly intervalDays?: number;
    readonly stability?: number;
    readonly difficulty?: number;
  } = {},
): FlashcardState {
  const due = new Date(Date.now() + (opts.dueOffsetHours ?? -4) * 3600 * 1000);
  return {
    enabled: true,
    front,
    back,
    intervalDays: opts.intervalDays ?? 0,
    stability: opts.stability ?? 1.2,
    difficulty: opts.difficulty ?? 4.8,
    reps: opts.reps ?? 0,
    lapses: 0,
    dueAt: due.toISOString(),
    lastReviewedAt: opts.reps ? new Date(Date.now() - 48 * 3600 * 1000).toISOString() : null,
    lastRating: opts.reps ? 'good' : null,
  };
}

const TS = '2026-04-18T10:20:30.000Z';

function blk(
  id: string,
  type: SyBlock['type'],
  content: string,
  extra: Partial<Omit<SyBlock, 'id' | 'type' | 'content'>> = {},
): SyBlock {
  return {
    id,
    type,
    content,
    indent: extra.indent ?? 0,
    ...(extra.headingLevel ? { headingLevel: extra.headingLevel } : {}),
    ...(extra.checked !== undefined ? { checked: extra.checked } : {}),
    ...(extra.calloutTone ? { calloutTone: extra.calloutTone } : {}),
    ...(extra.codeLang ? { codeLang: extra.codeLang } : {}),
    tags: extra.tags ?? [],
    attrs: extra.attrs ?? {},
    ...(extra.flashcard ? { flashcard: extra.flashcard } : {}),
    createdAt: TS,
    updatedAt: TS,
  };
}

/**
 * Seeds a rich, bilingual Chinese/English SiYuan PKM vault with 3 notebooks
 * and 10 densely interlinked documents using authentic SiYuan Block IDs.
 */
export function createSeedWorkspace(): SyWorkspace {
  const notebooks: SyNotebook[] = [
    {
      id: 'nb-pkm',
      name: 'PKM Knowledge Base',
      nameZh: '知识库 · PKM',
      icon: '🗂️',
      color: '#d23f31',
      description: 'Evergreen Zettelkasten notes, backlinks, FSRS flashcards, and review rituals.',
      collapsed: false,
      sortOrder: 0,
    },
    {
      id: 'nb-eng',
      name: 'Engineering Notes',
      nameZh: '工程笔记 · Engineering',
      icon: '⚙️',
      color: '#2563eb',
      description: 'Local-first architecture, block tree indexing, SQL queries, and system blueprints.',
      collapsed: false,
      sortOrder: 1,
    },
    {
      id: 'nb-reading',
      name: 'Reading Excerpts',
      nameZh: '阅读摘录 · Reading',
      icon: '📚',
      color: '#059669',
      description: 'Literature excerpts, mental models, and progressive summarization notes.',
      collapsed: false,
      sortOrder: 2,
    },
  ];

  const documents: SyDocument[] = [
    // 1. PKM Hub
    {
      id: '20260418100100-pkmhub1',
      notebookId: 'nb-pkm',
      parentDocId: null,
      title: '卡片盒笔记法与块级知识网络 · Zettelkasten & Block PKM',
      icon: '🧭',
      tags: ['pkm', 'zettelkasten', 'local-first'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:30:00.000Z',
      blocks: [
        blk('20260418100101-a1b2c3d', 'heading', '块级原子的核心理念 · Atomic Blocks Over Files', {
          headingLevel: 2,
        }),
        blk(
          '20260418100102-b2c3d4e',
          'paragraph',
          '在思源笔记（SiYuan）中，知识复用的最小单位不是文件，而是拥有稳定块 ID 的内容块。通过 ((20260418100502-eng0002 "本地优先的块级存储原则")) 与 [[双链引用与反链工作流 · Backlinks & Block Refs]]，同一条洞察可以在多个上下文中被实时引用而无需复制粘贴。 #pkm #zettelkasten',
          {
            tags: ['pkm', 'zettelkasten'],
            attrs: { alias: 'Block-Level PKM Core', priority: 'high' },
            flashcard: makeDueCard(
              'Why does SiYuan address individual Blocks rather than only whole Markdown files?',
              'Addressing atomic blocks via stable Block IDs lets a single idea be cited, queried, and scheduled as a flashcard across multiple documents without duplicating text.',
              { dueOffsetHours: -6 },
            ),
          },
        ),
        blk(
          '20260418100103-c3d4e5f',
          'callout',
          '实践提示：在编辑器中将鼠标悬停在任意 ((块引用)) 或 [[双链]] 上即可实时预览目标块内容；点击即可直接跳转并定位到原块。可结合 [[FSRS 间隔重复与卡片复习 · Spaced Flashcards]] 巩固核心概念。',
          { calloutTone: 'tip' },
        ),
        blk(
          '20260418100104-d4e5f6g',
          'paragraph',
          '这套方法直接呼应了 ((20260418100802-rea0002 "卢曼卡片盒的永久笔记原则")) 以及 [[《认知负荷与渐进式总结》笔记 · Cognitive Load & Progressive Summarization]] 中关于「降低检索摩擦」的论述。',
          { indent: 1 },
        ),
        blk(
          '20260418100105-e5f6g7h',
          'todo',
          '每周五整理本周新增的阅读摘录，并通过 [[每周知识整理清单 · Weekly Review Checklist]] 建立双链 #pkm',
          { checked: false, tags: ['pkm'], attrs: { priority: 'high' } },
        ),
      ],
    },

    // 2. PKM Backlinks & Block Refs
    {
      id: '20260418100200-pkmref2',
      notebookId: 'nb-pkm',
      parentDocId: '20260418100100-pkmhub1',
      title: '双链引用与反链工作流 · Backlinks & Block Refs',
      icon: '🔗',
      tags: ['pkm', 'backlinks'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:22:00.000Z',
      blocks: [
        blk('20260418100201-ref0001', 'heading', '两种连接语法 · Two Complementary Link Forms', {
          headingLevel: 2,
        }),
        blk(
          '20260418100202-ref0002',
          'paragraph',
          '1) 精确块引用 `((20260418100102-b2c3d4e "块级原子理念"))` 锁定到具体的 SiYuan Block ID，即使文档重命名也不会断裂；2) 主题双链 `[[本地优先软件架构设计 · Local-First Architecture]]` 适合快速串联宏观主题节点。 #pkm #backlinks',
          {
            tags: ['pkm', 'backlinks'],
            attrs: { memo: 'Prefer block-ref for definitions, wiki-link for topics' },
          },
        ),
        blk(
          '20260418100203-ref0003',
          'quote',
          '反向链接让写作从「单向归档」变成「双向对话」——当你打开一篇旧笔记时，右侧反链面板会自动聚合所有引用过它的新思考。见 ((20260418100602-eng0012 "倒排引用索引设计"))。',
        ),
        blk(
          '20260418100204-ref0004',
          'todo',
          '检查孤立节点：打开知识图谱视图，为度数为 0 的新笔记补充至少 2 条出链',
          { checked: false },
        ),
      ],
    },

    // 3. PKM FSRS Flashcards
    {
      id: '20260418100300-pkmfsr3',
      notebookId: 'nb-pkm',
      parentDocId: null,
      title: 'FSRS 间隔重复与卡片复习 · Spaced Flashcards',
      icon: '🧠',
      tags: ['pkm', 'fsrs', 'learning'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:18:00.000Z',
      blocks: [
        blk('20260418100301-fsr0001', 'heading', '记忆稳定性与可提取性模型 · FSRS Core', {
          headingLevel: 2,
        }),
        blk(
          '20260418100302-fsr0002',
          'math',
          'R(t, S) = (1 + F \\cdot \\frac{t}{S})^{C}, \\quad I(R, S) = \\frac{S}{F} \\cdot (R^{1/C} - 1)',
          {
            attrs: { memo: 'Retrievability decay curve in FSRS' },
            flashcard: makeDueCard(
              'In FSRS spaced repetition, what do Stability (S) and Difficulty (D) control?',
              'Stability (S) is the interval in days at which recall probability drops to 90%; Difficulty (D, 1-10) governs how steeply S grows after each successful review.',
              { dueOffsetHours: -5 },
            ),
          },
        ),
        blk(
          '20260418100303-fsr0003',
          'paragraph',
          '在思源笔记中，任意内容块都可以直接制卡（Riff 闪卡），复习时仍保留完整上下文链接，避免孤立背诵。结合 ((20260418101002-rea0022 "渐进式总结的四个层次")) 与 [[卡片盒笔记法与块级知识网络 · Zettelkasten & Block PKM]] 效果最佳。 #fsrs',
          { tags: ['fsrs'] },
        ),
        blk(
          '20260418100304-fsr0004',
          'callout',
          '制卡准则：每张闪卡只测试一个最小知识点；使用 Again / Hard / Good / Easy 诚实评分以校准间隔增长曲线。',
          { calloutTone: 'info' },
        ),
      ],
    },

    // 4. PKM Weekly Review Checklist
    {
      id: '20260418100400-pkmrev4',
      notebookId: 'nb-pkm',
      parentDocId: null,
      title: '每周知识整理清单 · Weekly Review Checklist',
      icon: '✅',
      tags: ['pkm', 'workflow'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:10:00.000Z',
      blocks: [
        blk('20260418100401-rev0001', 'heading', '周度复盘流程 · Weekly PKM Ritual', {
          headingLevel: 2,
        }),
        blk(
          '20260418100402-rev0002',
          'todo',
          '在查询工作室执行 `type:todo status:open` 清理跨文档遗留待办事项',
          { checked: false, attrs: { priority: 'high' } },
        ),
        blk(
          '20260418100403-rev0003',
          'todo',
          '将本周在 [[《设计数据密集型应用》精读 · DDIA Study Notes]] 中摘录的 3 条核心结论提炼为永久块并链接至 [[本地优先软件架构设计 · Local-First Architecture]]',
          { checked: false },
        ),
        blk(
          '20260418100404-rev0004',
          'todo',
          '完成今日到期闪卡复习并导出一次 SiYuan JSON 工作区离线备份',
          { checked: true },
        ),
        blk(
          '20260418100405-rev0005',
          'paragraph',
          '参考 ((20260418100702-eng0022 "常用类 SQL 块查询模板")) 快速定位本周修改过的架构笔记。',
        ),
      ],
    },

    // 5. Engineering: Local-First Architecture
    {
      id: '20260418100500-engloc5',
      notebookId: 'nb-eng',
      parentDocId: null,
      title: '本地优先软件架构设计 · Local-First Architecture',
      icon: '🏗️',
      tags: ['architecture', 'local-first', 'engineering'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:25:00.000Z',
      blocks: [
        blk('20260418100501-eng0001', 'heading', '七项本地优先原则 · Seven Ideals of Local-First', {
          headingLevel: 2,
        }),
        blk(
          '20260418100502-eng0002',
          'paragraph',
          '本地优先软件将数据主权完整交还用户：零延迟本地读写、完全离线可用、跨设备可移植导出（JSON / Markdown），且网络与云端 AI 仅作为按需增强层。 #architecture #local-first',
          {
            tags: ['architecture', 'local-first'],
            attrs: { priority: 'high', source: 'Ink & Switch' },
            flashcard: makeDueCard(
              'What are the core guarantees of Local-First software architecture?',
              'Instant local reads/writes, full offline capability without mandatory sign-in, long-term data ownership via open formats (JSON/Markdown), and optional on-demand sync or AI.',
              { dueOffsetHours: -3 },
            ),
          },
        ),
        blk(
          '20260418100503-eng0003',
          'code',
          'interface BlockStorageContract {\n  readVault(): SyWorkspace;\n  writeVault(next: SyWorkspace): void;\n  exportArchive(): string; // Open JSON + Markdown portability\n}',
          { codeLang: 'typescript', tags: ['architecture'] },
        ),
        blk(
          '20260418100504-eng0004',
          'callout',
          '设计约束：网络断开或运行时暂离（transient disconnect）绝不能清空本地工作区状态。详见 [[块级大纲数据结构与索引 · Block Tree & Indexing]] 与 ((20260418100902-rea0012 "DDIA 复制与状态机洞察"))。',
          { calloutTone: 'warn', tags: ['architecture'] },
        ),
        blk(
          '20260418100505-eng0005',
          'todo',
          '验证断网与 transient-disconnect 场景下本地编辑内容 100% 保留 #architecture',
          { checked: false, tags: ['architecture'] },
        ),
      ],
    },

    // 6. Engineering: Block Tree & Indexing
    {
      id: '20260418100600-engblk6',
      notebookId: 'nb-eng',
      parentDocId: '20260418100500-engloc5',
      title: '块级大纲数据结构与索引 · Block Tree & Indexing',
      icon: '🌲',
      tags: ['architecture', 'data-structures'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:15:00.000Z',
      blocks: [
        blk('20260418100601-eng0011', 'heading', 'SiYuan Block ID 与倒排反链索引', {
          headingLevel: 2,
        }),
        blk(
          '20260418100602-eng0012',
          'paragraph',
          '每个块采用 `YYYYMMDDHHmmss-xxxxxxx` 格式全局唯一 ID，使块级引用在文档拆分、重组或导出为 Markdown IAL 后依然可精确解析。构建内存 `blockById` 与 `docByTitleKey` 索引即可在 O(N) 扫描内实时生成反链和图谱边。 #architecture',
          {
            tags: ['architecture'],
            attrs: { alias: 'Inverted Reference Index' },
            flashcard: makeDueCard(
              'What is the format of a canonical SiYuan Block ID and why include a timestamp prefix?',
              'YYYYMMDDHHmmss-xxxxxxx (14-digit timestamp + hyphen + 7 lowercase alphanumerics). The timestamp prefix makes IDs roughly chronological while the random suffix avoids collisions offline.',
              { dueOffsetHours: -2 },
            ),
          },
        ),
        blk(
          '20260418100603-eng0013',
          'code',
          'const SIYUAN_BLOCK_ID = /^\\d{14}-[a-z0-9]{7}$/;\nconst BLOCK_REF = /\\(\\((\\d{14}-[a-z0-9]{7})(?:\\s+["\']([^"\']+)["\'])?\\)\\)/g;',
          { codeLang: 'typescript', tags: ['architecture'] },
        ),
        blk(
          '20260418100604-eng0014',
          'paragraph',
          '上游概念参考 ((20260418100102-b2c3d4e "块级原子核心")) 与 [[SQL 块查询语法手册 · Block Query Reference]]。',
        ),
      ],
    },

    // 7. Engineering: Block Query Reference
    {
      id: '20260418100700-engsql7',
      notebookId: 'nb-eng',
      parentDocId: null,
      title: 'SQL 块查询语法手册 · Block Query Reference',
      icon: '🔍',
      tags: ['architecture', 'sql', 'query'],
      createdAt: TS,
      updatedAt: '2026-04-18T11:05:00.000Z',
      blocks: [
        blk('20260418100701-eng0021', 'heading', '多维过滤语法 · Structured Block Filters', {
          headingLevel: 2,
        }),
        blk(
          '20260418100702-eng0022',
          'paragraph',
          '在块查询工作室中，你可以组合 `type:todo status:open`、`#architecture`、`notebook:engineering`、`attr:priority=high`、`has:flashcard` 与 `has:ref`，即时检索所有笔记本中的内容块并查看对应的 SQL 预览语句。 #architecture #sql',
          { tags: ['architecture', 'sql'], attrs: { priority: 'medium' } },
        ),
        blk(
          '20260418100703-eng0023',
          'code',
          "SELECT id, box, type, content\nFROM blocks\nWHERE type = 'todo' AND checked = 0\nORDER BY updated DESC LIMIT 100;",
          { codeLang: 'sql' },
        ),
        blk(
          '20260418100704-eng0024',
          'paragraph',
          '配合 [[每周知识整理清单 · Weekly Review Checklist]] 与 [[块级大纲数据结构与索引 · Block Tree & Indexing]]，把零散待办与架构决策统一纳入视图。',
        ),
      ],
    },

    // 8. Reading: How to Take Smart Notes
    {
      id: '20260418100800-reasmt8',
      notebookId: 'nb-reading',
      parentDocId: null,
      title: '《如何高效学习与记笔记》摘录 · How to Take Smart Notes',
      icon: '📖',
      tags: ['reading', 'zettelkasten', 'pkm'],
      createdAt: TS,
      updatedAt: '2026-04-18T10:55:00.000Z',
      blocks: [
        blk('20260418100801-rea0001', 'heading', '闪念笔记、文献笔记与永久笔记 · Three Note Types', {
          headingLevel: 2,
        }),
        blk(
          '20260418100802-rea0002',
          'quote',
          '写作不是思考结束后的结果，写作本身就是思考的媒介。将文献摘录用自己的语言改写为原子化永久笔记，并主动寻找它在现有知识图谱中的连接位置。 #zettelkasten',
          {
            tags: ['zettelkasten'],
            attrs: { author: 'Sönke Ahrens' },
            flashcard: makeDueCard(
              'In Sönke Ahrens’s "How to Take Smart Notes", what distinguishes a Permanent Note from a Literature Note?',
              'A Literature Note briefly summarizes a source in your own words with citations; a Permanent Note is self-contained, written for your future self, and explicitly linked to existing notes in your slip-box.',
              { dueOffsetHours: -1 },
            ),
          },
        ),
        blk(
          '20260418100803-rea0003',
          'paragraph',
          '参见实践指南 [[卡片盒笔记法与块级知识网络 · Zettelkasten & Block PKM]] 以及 [[《认知负荷与渐进式总结》笔记 · Cognitive Load & Progressive Summarization]]。',
        ),
      ],
    },

    // 9. Reading: DDIA Study Notes
    {
      id: '20260418100900-readdi9',
      notebookId: 'nb-reading',
      parentDocId: null,
      title: '《设计数据密集型应用》精读 · DDIA Study Notes',
      icon: '📕',
      tags: ['reading', 'architecture', 'distributed-systems'],
      createdAt: TS,
      updatedAt: '2026-04-18T10:48:00.000Z',
      blocks: [
        blk('20260418100901-rea0011', 'heading', '派生数据与单源事实 · Derived Data & Source of Truth', {
          headingLevel: 2,
        }),
        blk(
          '20260418100902-rea0012',
          'quote',
          '区分「记录系统（System of Record）」与「派生数据（Derived Data）」：文档与块内容是单一事实源，而反链索引、知识图谱与全文查询视图都是可以从事实源确定性重建的派生视图。 #architecture',
          {
            tags: ['architecture'],
            attrs: { author: 'Martin Kleppmann', chapter: 'Ch. 11-12' },
            flashcard: makeDueCard(
              'How does DDIA distinguish a System of Record from Derived Data in a PKM vault?',
              'The canonical blocks and documents are the System of Record; backlink lists, knowledge graphs, and query results are Derived Data that can be deterministically recomputed whenever blocks change.',
              { dueOffsetHours: 12, reps: 2, intervalDays: 6, stability: 6 },
            ),
          },
        ),
        blk(
          '20260418100903-rea0013',
          'paragraph',
          '这一思想直接指导了 [[本地优先软件架构设计 · Local-First Architecture]] 与 [[块级大纲数据结构与索引 · Block Tree & Indexing]] 的索引重建机制。',
        ),
      ],
    },

    // 10. Reading: Cognitive Load & Progressive Summarization
    {
      id: '20260418101000-reacog0',
      notebookId: 'nb-reading',
      parentDocId: null,
      title: '《认知负荷与渐进式总结》笔记 · Cognitive Load & Progressive Summarization',
      icon: '✨',
      tags: ['reading', 'learning', 'pkm'],
      createdAt: TS,
      updatedAt: '2026-04-18T10:40:00.000Z',
      blocks: [
        blk('20260418101001-rea0021', 'heading', '渐进式压缩与长期检索 · Designing Notes for Future Discovery', {
          headingLevel: 2,
        }),
        blk(
          '20260418101002-rea0022',
          'callout',
          '渐进式总结四层结构：1) 原始摘录块 → 2) 关键句加粗 → 3) 核心洞察 Callout → 4) 独立总结块与 FSRS 闪卡。配合 ((20260418100302-fsr0002 "FSRS 记忆衰减公式")) 显著降低复习阻力。',
          {
            calloutTone: 'note',
            flashcard: makeDueCard(
              'Why combine Progressive Summarization with Spaced Repetition?',
              'Progressive summarization compresses dense source passages into scannable highlights, while spaced repetition ensures the distilled concepts stay active in long-term memory.',
              { dueOffsetHours: -2 },
            ),
          },
        ),
        blk(
          '20260418101003-rea0023',
          'paragraph',
          '延伸阅读：[[《如何高效学习与记笔记》摘录 · How to Take Smart Notes]] 与 [[FSRS 间隔重复与卡片复习 · Spaced Flashcards]]。',
        ),
      ],
    },
  ];

  return {
    version: 1,
    notebooks,
    documents,
    settings: {
      locale: 'zh',
      surfaceTheme: 'light',
      followSystemTheme: true,
      showBlockIds: true,
      workspaceName: 'SiYuan · 思源知识库',
    },
  };
}
