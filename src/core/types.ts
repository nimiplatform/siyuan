export type AppLocale = 'zh' | 'en';
export type SurfaceTheme = 'light' | 'dark';
export type SyNavView = 'editor' | 'graph' | 'flashcards' | 'query' | 'export';

export type SyBlockType =
  | 'heading'
  | 'paragraph'
  | 'callout'
  | 'todo'
  | 'code'
  | 'quote'
  | 'math';

export type CalloutTone = 'info' | 'tip' | 'warn' | 'note';
export type FlashcardRating = 'again' | 'hard' | 'good' | 'easy';

export interface FlashcardState {
  readonly enabled: boolean;
  readonly front: string;
  readonly back: string;
  readonly intervalDays: number;
  readonly stability: number;
  readonly difficulty: number;
  readonly reps: number;
  readonly lapses: number;
  readonly dueAt: string;
  readonly lastReviewedAt: string | null;
  readonly lastRating: FlashcardRating | null;
}

export interface SyBlock {
  readonly id: string;
  readonly type: SyBlockType;
  readonly content: string;
  readonly indent: number;
  readonly headingLevel?: 1 | 2 | 3;
  readonly checked?: boolean;
  readonly calloutTone?: CalloutTone;
  readonly codeLang?: string;
  readonly tags: readonly string[];
  readonly attrs: Readonly<Record<string, string>>;
  readonly flashcard?: FlashcardState;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SyDocument {
  readonly id: string;
  readonly notebookId: string;
  readonly parentDocId: string | null;
  readonly title: string;
  readonly icon: string;
  readonly tags: readonly string[];
  readonly blocks: readonly SyBlock[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SyNotebook {
  readonly id: string;
  readonly name: string;
  readonly nameZh: string;
  readonly icon: string;
  readonly color: string;
  readonly description: string;
  readonly collapsed: boolean;
  readonly sortOrder: number;
}

export interface SyWorkspaceSettings {
  readonly locale: AppLocale;
  readonly surfaceTheme: SurfaceTheme;
  readonly followSystemTheme: boolean;
  readonly showBlockIds: boolean;
  readonly workspaceName: string;
}

export interface SyWorkspace {
  readonly version: 1;
  readonly notebooks: readonly SyNotebook[];
  readonly documents: readonly SyDocument[];
  readonly settings: SyWorkspaceSettings;
}

export const BLOCK_TYPE_OPTIONS: readonly {
  readonly value: SyBlockType;
  readonly labelEn: string;
  readonly labelZh: string;
  readonly shortBadge: string;
}[] = [
  { value: 'paragraph', labelEn: 'Paragraph', labelZh: '段落', shortBadge: 'P' },
  { value: 'heading', labelEn: 'Heading', labelZh: '标题', shortBadge: 'H' },
  { value: 'callout', labelEn: 'Callout', labelZh: '提示框', shortBadge: '!' },
  { value: 'todo', labelEn: 'To-do', labelZh: '待办', shortBadge: '☐' },
  { value: 'code', labelEn: 'Code', labelZh: '代码块', shortBadge: '</>' },
  { value: 'quote', labelEn: 'Quote', labelZh: '引述', shortBadge: '“' },
  { value: 'math', labelEn: 'Math', labelZh: '公式', shortBadge: '∑' },
];

export const NOTEBOOK_COLORS = [
  '#d23f31',
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
] as const;
