import {
  Download,
  FileText,
  Languages,
  Layers,
  Moon,
  Network,
  SearchCode,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SurfaceTheme, SyNavView } from '@/core/types';
import { SiYuanLogo } from './SiYuanLogo';

export interface TopBarProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly surfaceTheme: SurfaceTheme;
  readonly activeView: SyNavView;
  readonly docCount: number;
  readonly dueFlashcardsCount: number;
  readonly onSelectView: (view: SyNavView) => void;
  readonly onToggleLocale: () => void;
  readonly onToggleSurface: () => void;
  readonly onOpenAiDrawer: () => void;
}

export function TopBar({
  copy,
  locale,
  surfaceTheme,
  activeView,
  docCount,
  dueFlashcardsCount,
  onSelectView,
  onToggleLocale,
  onToggleSurface,
  onOpenAiDrawer,
}: TopBarProps) {
  const navItems: {
    readonly id: SyNavView;
    readonly testId: string;
    readonly label: string;
    readonly icon: typeof FileText;
    readonly badge?: number;
  }[] = [
    { id: 'editor', testId: 'sy-nav-editor', label: copy.navEditor, icon: FileText },
    { id: 'graph', testId: 'sy-nav-graph', label: copy.navGraph, icon: Network },
    {
      id: 'flashcards',
      testId: 'sy-nav-flashcards',
      label: copy.navFlashcards,
      icon: Layers,
      badge: dueFlashcardsCount,
    },
    { id: 'query', testId: 'sy-nav-query', label: copy.navQuery, icon: SearchCode },
    { id: 'export', testId: 'sy-nav-export', label: copy.navExport, icon: Download },
  ];

  return (
    <header
      className="flex items-center justify-between gap-3 px-3.5 h-13 border-b shrink-0 select-none"
      style={{
        backgroundColor: 'var(--sy-surface)',
        borderColor: 'var(--sy-border)',
      }}
    >
      {/* Left: SiYuan brand identity */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0"
          style={{ backgroundColor: 'var(--sy-accent-soft)' }}
        >
          <SiYuanLogo size={20} />
        </div>
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="font-bold text-sm tracking-tight truncate">
            {locale === 'zh' ? '思源笔记' : 'SiYuan'}
          </span>
          <span
            className="hidden lg:inline text-xs truncate"
            style={{ color: 'var(--sy-muted)' }}
          >
            {copy.brandSub}
          </span>
        </div>

        <span
          className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border"
          style={{
            backgroundColor: 'var(--sy-surface-subtle)',
            borderColor: 'var(--sy-border)',
            color: 'var(--sy-text-secondary)',
          }}
          title={locale === 'zh' ? '文档总数' : 'Total Documents'}
        >
          <span data-testid="sy-doc-count" className="font-semibold tabular-nums">
            {docCount}
          </span>
          <span className="hidden sm:inline">{copy.docsUnit}</span>
        </span>
      </div>

      {/* Center: Primary PKM Workstation Tabs */}
      <nav
        aria-label="SiYuan primary views"
        className="flex items-center gap-1 p-1 rounded-lg border overflow-x-auto"
        style={{
          backgroundColor: 'var(--sy-surface-subtle)',
          borderColor: 'var(--sy-border)',
        }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={item.testId}
              onClick={() => onSelectView(item.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--sy-surface)' : 'transparent',
                color: active ? 'var(--sy-accent)' : 'var(--sy-text-secondary)',
                boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <Icon size={14} />
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: active ? 'var(--sy-accent)' : 'var(--sy-accent-soft)',
                    color: active ? '#ffffff' : 'var(--sy-accent)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Bilingual toggle, surface tone toggle, and on-demand AI Synthesizer trigger */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          data-testid="sy-locale-toggle"
          onClick={onToggleLocale}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--sy-surface-subtle)',
            borderColor: 'var(--sy-border)',
            color: 'var(--sy-text-secondary)',
          }}
          title={locale === 'zh' ? 'Switch to English' : '切换为中文'}
        >
          <Languages size={14} />
          <span>{locale === 'zh' ? '中 / EN' : 'EN / 中'}</span>
        </button>

        <button
          type="button"
          data-testid="sy-surface-toggle"
          onClick={onToggleSurface}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md border transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--sy-surface-subtle)',
            borderColor: 'var(--sy-border)',
            color: 'var(--sy-text-secondary)',
          }}
          aria-label={surfaceTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          title={surfaceTheme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        >
          {surfaceTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        <button
          type="button"
          data-testid="sy-open-ai-btn"
          onClick={onOpenAiDrawer}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--sy-accent)',
          }}
        >
          <Sparkles size={14} />
          <span className="hidden sm:inline">{copy.openAiBtn}</span>
        </button>
      </div>
    </header>
  );
}
