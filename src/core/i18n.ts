import type { AppLocale } from './types';

export interface UiCopy {
  readonly brandSub: string;
  readonly navEditor: string;
  readonly navGraph: string;
  readonly navFlashcards: string;
  readonly navQuery: string;
  readonly navExport: string;
  readonly openAiBtn: string;
  readonly docsUnit: string;
  readonly blocksUnit: string;
  readonly notebooksHeader: string;
  readonly newNotebook: string;
  readonly newDoc: string;
  readonly searchDocs: string;
  readonly addBlock: string;
  readonly copyBlockRef: string;
  readonly copied: string;
  readonly toggleFlashcard: string;
  readonly deleteBlock: string;
  readonly indentBlock: string;
  readonly outdentBlock: string;
  readonly moveUp: string;
  readonly moveDown: string;
  readonly tabOutline: string;
  readonly tabBacklinks: string;
  readonly tabOutgoing: string;
  readonly tabAttrs: string;
  readonly noOutline: string;
  readonly noBacklinks: string;
  readonly noOutgoing: string;
  readonly graphTitle: string;
  readonly graphSubtitle: string;
  readonly allNotebooks: string;
  readonly blockRefLegend: string;
  readonly wikiLinkLegend: string;
  readonly openInEditor: string;
  readonly flashcardsTitle: string;
  readonly dueCount: string;
  readonly learningCount: string;
  readonly masteredCount: string;
  readonly showAnswer: string;
  readonly allCaughtUp: string;
  readonly reviewAgain: string;
  readonly reviewHard: string;
  readonly reviewGood: string;
  readonly reviewEasy: string;
  readonly jumpToSource: string;
  readonly queryTitle: string;
  readonly queryPlaceholder: string;
  readonly queryMatches: string;
  readonly sqlPreviewLabel: string;
  readonly exportTitle: string;
  readonly exportJsonBtn: string;
  readonly exportMdBtn: string;
  readonly importTitle: string;
  readonly importJsonBtn: string;
  readonly importMdBtn: string;
  readonly resetSeedBtn: string;
  readonly aiDrawerTitle: string;
  readonly aiModeNote: string;
  readonly aiModeFlashcards: string;
  readonly aiSampleBtn: string;
  readonly aiGenerateBtn: string;
  readonly aiGenerating: string;
  readonly aiSaveNoteBtn: string;
  readonly aiTargetNotebook: string;
  readonly aiPromptPlaceholder: string;
  readonly aiCancelBtn: string;
}

const ZH_COPY: UiCopy = {
  brandSub: '思源笔记 · 块级 PKM',
  navEditor: '大纲编辑',
  navGraph: '知识图谱',
  navFlashcards: '闪卡复习',
  navQuery: '块查询',
  navExport: '导入导出',
  openAiBtn: 'AI 综合器',
  docsUnit: '篇文档',
  blocksUnit: '个块',
  notebooksHeader: '笔记本与文档树',
  newNotebook: '新建笔记本',
  newDoc: '新建文档',
  searchDocs: '筛选文档标题或标签…',
  addBlock: '添加块',
  copyBlockRef: '复制块引用 ((id))',
  copied: '已复制',
  toggleFlashcard: '标记为闪卡',
  deleteBlock: '删除块',
  indentBlock: '缩进',
  outdentBlock: '取消缩进',
  moveUp: '上移',
  moveDown: '下移',
  tabOutline: '大纲',
  tabBacklinks: '反链',
  tabOutgoing: '出链',
  tabAttrs: '属性',
  noOutline: '当前文档暂无标题块。',
  noBacklinks: '暂无其他文档引用此文档。使用 ((块ID)) 或 [[标题]] 建立连接。',
  noOutgoing: '当前文档尚无出链引用。',
  graphTitle: '交互式知识图谱',
  graphSubtitle: '点击节点检视连接或直接跳转至大纲编辑器；颜色对应所属笔记本。',
  allNotebooks: '全部笔记本',
  blockRefLegend: '((块引用))',
  wikiLinkLegend: '[[双链]]',
  openInEditor: '在编辑器打开',
  flashcardsTitle: 'Riff / FSRS 间隔复习闪卡',
  dueCount: '待复习',
  learningCount: '学习中',
  masteredCount: '已掌握',
  showAnswer: '显示答案',
  allCaughtUp: '当前卡组所有到期闪卡已复习完成！',
  reviewAgain: '重来',
  reviewHard: '困难',
  reviewGood: '良好',
  reviewEasy: '简单',
  jumpToSource: '定位来源块',
  queryTitle: '块属性与类 SQL 查询工作室',
  queryPlaceholder: '输入查询，例如 type:todo status:open 或 #architecture …',
  queryMatches: '条匹配块',
  sqlPreviewLabel: '等效 SQL 预览',
  exportTitle: '离线便携导出与导入',
  exportJsonBtn: '导出 SiYuan JSON 归档',
  exportMdBtn: '导出 Markdown + Frontmatter 包',
  importTitle: '导入工作区 JSON 或 Markdown 文档',
  importJsonBtn: '导入 JSON 工作区',
  importMdBtn: '导入 Markdown 为新文档',
  resetSeedBtn: '重置示例知识库',
  aiDrawerTitle: 'AI 知识综合器',
  aiModeNote: '合成双链卡片盒笔记',
  aiModeFlashcards: '从当前文档提炼闪卡',
  aiSampleBtn: '填入示例提示词',
  aiGenerateBtn: '开始综合生成',
  aiGenerating: '正在通过 Nimi Runtime 流式综合…',
  aiSaveNoteBtn: '一键插入笔记到笔记本',
  aiTargetNotebook: '目标笔记本',
  aiPromptPlaceholder: '描述你想综合的主题、概念对比，或要求结合已有笔记块建立双链…',
  aiCancelBtn: '停止生成',
};

const EN_COPY: UiCopy = {
  brandSub: 'Block-Level PKM',
  navEditor: 'Editor',
  navGraph: 'Graph',
  navFlashcards: 'Flashcards',
  navQuery: 'Query Studio',
  navExport: 'Portability',
  openAiBtn: 'AI Synthesizer',
  docsUnit: 'docs',
  blocksUnit: 'blocks',
  notebooksHeader: 'Notebooks & Document Tree',
  newNotebook: 'New Notebook',
  newDoc: 'New Note',
  searchDocs: 'Filter documents or tags…',
  addBlock: 'Add Block',
  copyBlockRef: 'Copy ((block-ref))',
  copied: 'Copied',
  toggleFlashcard: 'Toggle Flashcard',
  deleteBlock: 'Delete Block',
  indentBlock: 'Indent',
  outdentBlock: 'Outdent',
  moveUp: 'Move Up',
  moveDown: 'Move Down',
  tabOutline: 'Outline',
  tabBacklinks: 'Backlinks',
  tabOutgoing: 'Outgoing',
  tabAttrs: 'Attrs',
  noOutline: 'No heading blocks in this document yet.',
  noBacklinks: 'No incoming backlinks yet. Cite blocks with ((id)) or [[Title]].',
  noOutgoing: 'No outgoing block references or wiki links in this document.',
  graphTitle: 'Interactive Knowledge Graph',
  graphSubtitle: 'Click any node to inspect connections or jump straight into the outliner.',
  allNotebooks: 'All Notebooks',
  blockRefLegend: '((Block Ref))',
  wikiLinkLegend: '[[Wiki Link]]',
  openInEditor: 'Open in Editor',
  flashcardsTitle: 'Riff / FSRS Spaced Flashcard Deck',
  dueCount: 'Due Now',
  learningCount: 'Learning',
  masteredCount: 'Mastered',
  showAnswer: 'Show Answer',
  allCaughtUp: 'All due flashcards in this deck are reviewed!',
  reviewAgain: 'Again',
  reviewHard: 'Hard',
  reviewGood: 'Good',
  reviewEasy: 'Easy',
  jumpToSource: 'Jump to Source Block',
  queryTitle: 'Block Attribute & SQL-like Query Studio',
  queryPlaceholder: 'Query blocks, e.g. type:todo status:open or #architecture …',
  queryMatches: 'matching blocks',
  sqlPreviewLabel: 'Equivalent SQL Preview',
  exportTitle: 'Offline JSON & Markdown Portability',
  exportJsonBtn: 'Export SiYuan JSON Archive',
  exportMdBtn: 'Export Markdown + Frontmatter Bundle',
  importTitle: 'Import Workspace JSON or Markdown Document',
  importJsonBtn: 'Import JSON Archive',
  importMdBtn: 'Import Markdown as Document',
  resetSeedBtn: 'Reset Seed Vault',
  aiDrawerTitle: 'AI Knowledge Synthesizer',
  aiModeNote: 'Synthesize Zettelkasten Note',
  aiModeFlashcards: 'Extract Flashcards from Doc',
  aiSampleBtn: 'Load Sample Prompt',
  aiGenerateBtn: 'Synthesize',
  aiGenerating: 'Streaming synthesis via Nimi Runtime…',
  aiSaveNoteBtn: 'Insert Note into Notebook',
  aiTargetNotebook: 'Target Notebook',
  aiPromptPlaceholder: 'Describe a topic to synthesize into an interlinked block note with ((refs)) and [[links]]…',
  aiCancelBtn: 'Cancel',
};

export function getUiCopy(locale: AppLocale): UiCopy {
  return locale === 'zh' ? ZH_COPY : EN_COPY;
}
