import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope } from '@nimiplatform/app-shell';
import { App } from '@/App';

function mountFakeNimiShell(): HTMLElement {
  const existing = document.querySelector('nimi-shell');
  if (existing) existing.remove();
  const shell = document.createElement('nimi-shell');
  shell.setAttribute('app-id', 'io.github.nimiplatform.siyuan');
  document.body.appendChild(shell);
  return shell;
}

describe('SiYuan PKM Workstation UI & Non-Intrusive Nimi v2 Flows', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mountFakeNimiShell();
  });

  it('opens offline with 10 seeded documents, zero <nimi-model-pill> outside AI drawer, and supports Graph, Flashcards, Query & ref click-to-jump', () => {
    render(<App />);

    // Required stable hooks
    expect(screen.getByTestId('sy-nav-editor')).toBeInTheDocument();
    expect(screen.getByTestId('sy-nav-graph')).toBeInTheDocument();
    expect(screen.getByTestId('sy-nav-flashcards')).toBeInTheDocument();
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('10');
    expect(screen.getByTestId('sy-open-ai-btn')).toBeInTheDocument();

    // Zero intrusion: no <nimi-model-pill> outside AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();
    expect(screen.queryByTestId('sy-ai-drawer')).toBeNull();

    // Hovering a ((block-ref)) shows live popover preview & clicking jumps to target document
    const refBtn = document.querySelector('[data-block-ref="20260418100502-eng0002"]');
    expect(refBtn).not.toBeNull();
    fireEvent.mouseEnter(refBtn!.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('本地优先软件架构设计');
    fireEvent.click(refBtn!);
    expect((screen.getByLabelText('Document Title') as HTMLInputElement).value).toContain(
      'Local-First Architecture',
    );

    // Interactive Knowledge Graph SVG
    fireEvent.click(screen.getByTestId('sy-nav-graph'));
    const svg = screen.getByTestId('sy-knowledge-graph-svg');
    expect(svg.querySelectorAll('[data-graph-node]').length).toBe(10);
    expect(svg.querySelectorAll('[data-edge-kind="block-ref"]').length).toBeGreaterThanOrEqual(4);
    expect(svg.querySelectorAll('[data-edge-kind="wiki-link"]').length).toBeGreaterThanOrEqual(8);

    // Spaced Flashcards review flow (reveal + rate Good)
    fireEvent.click(screen.getByTestId('sy-nav-flashcards'));
    fireEvent.click(screen.getByTestId('sy-flashcard-reveal-btn'));
    fireEvent.click(screen.getByRole('button', { name: /良好|Good/i }));

    // Query Studio
    fireEvent.click(screen.getByTestId('sy-nav-query'));
    const queryInput = screen.getByLabelText('Block Query Input');
    fireEvent.change(queryInput, { target: { value: '#architecture' } });
    expect(screen.getByTestId('sy-query-results')).toHaveTextContent('Local-First Architecture');
  });

  it('completes AI Knowledge Synthesizer generation + 1-click Insert Note into Notebook, incrementing sy-doc-count', async () => {
    const generatedPayload = JSON.stringify({
      title: 'Synthesized Zettelkasten Bridge Note',
      notebookId: 'nb-pkm',
      icon: '🧩',
      summary: 'Bridges Block PKM with Local-First Architecture and FSRS cards.',
      tags: ['pkm', 'architecture', 'fsrs'],
      blocks: [
        { type: 'heading', headingLevel: 2, content: 'Bridging Local-First & Block PKM' },
        {
          type: 'paragraph',
          content:
            'Connects ((20260418100102-b2c3d4e "Block Core")) with [[本地优先软件架构设计 · Local-First Architecture]] #pkm',
        },
        { type: 'todo', checked: false, content: 'Review synthesized flashcards tomorrow' },
      ],
      flashcards: [
        {
          front: 'How do backlinks and FSRS reinforce each other?',
          back: 'Backlinks preserve semantic context while FSRS optimizes retrieval timing.',
        },
      ],
    });

    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: `\`\`\`json\n${generatedPayload}\n\`\`\``,
          sequence: '1',
          itemIndex: 0,
        };
        yield { type: 'completed', sequence: '2' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const scopeController = new AbortController();
    const mockRequireRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: scopeController.signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    render(<App requireRuntimeFn={mockRequireRuntime} />);
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('10');

    // Open on-demand AI Synthesizer drawer
    fireEvent.click(screen.getByTestId('sy-open-ai-btn'));
    const drawer = screen.getByTestId('sy-ai-drawer');
    expect(drawer).toBeInTheDocument();

    // <nimi-model-pill slot-id="knowledge_synthesizer"> mounted ONLY inside drawer
    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('knowledge_synthesizer');

    // Load sample prompt and generate
    fireEvent.click(screen.getByTestId('sy-ai-sample-btn'));
    const input = screen.getByTestId('sy-ai-input') as HTMLTextAreaElement;
    expect(input.value.length).toBeGreaterThan(20);

    fireEvent.click(screen.getByTestId('sy-ai-generate-btn'));

    const saveBtn = await screen.findByTestId('sy-ai-save-btn');
    expect(screen.getByText(/Synthesized Zettelkasten Bridge Note/)).toBeInTheDocument();

    // 1-click Insert Note into Notebook increments sy-doc-count and opens the note in editor
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('sy-ai-drawer')).toBeNull();
    });
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('11');
    expect((screen.getByLabelText('Document Title') as HTMLInputElement).value).toBe(
      'Synthesized Zettelkasten Bridge Note',
    );
  });

  it('surfaces sy-ai-error on invalid AI JSON and cancels cleanly when connection is required', async () => {
    const invalidRequire = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield { type: 'delta', text: 'unstructured prose only', sequence: '1', itemIndex: 0 };
                  yield { type: 'completed', sequence: '2' };
                }
                return Object.assign(gen(), { cancel: async () => {} });
              },
            },
          },
        },
      } as unknown as NimiAppScope,
    }));

    const { unmount } = render(<App requireRuntimeFn={invalidRequire} />);
    fireEvent.click(screen.getByTestId('sy-open-ai-btn'));
    fireEvent.click(screen.getByTestId('sy-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('sy-ai-generate-btn'));
    expect(await screen.findByTestId('sy-ai-error')).toBeInTheDocument();
    unmount();

    // Disconnected runtime delegates to Nimi Center without showing sy-ai-error
    const blockedRequire = vi.fn(async () => ({
      ok: false as const,
      reason: 'disconnected' as const,
      reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
      prompted: true,
    }));

    render(<App requireRuntimeFn={blockedRequire} />);
    fireEvent.click(screen.getByTestId('sy-open-ai-btn'));
    fireEvent.click(screen.getByTestId('sy-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('sy-ai-generate-btn'));
    await waitFor(() => {
      expect(blockedRequire).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('sy-ai-error')).toBeNull();
  });

  it('retains all local notebooks, documents, edits, and flashcards across transient nimi:scope-change({ scope: null, retained: true })', () => {
    const shell = mountFakeNimiShell();
    render(<App />);

    // Modify active document title locally
    fireEvent.change(screen.getByLabelText('Document Title'), {
      target: { value: 'Offline Preserved Zettelkasten Hub' },
    });
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('10');

    // Simulate transient Nimi Runtime disconnect
    act(() => {
      shell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: {
            scope: null,
            retained: true,
            reason: 'transient-disconnect',
          },
        }),
      );
    });

    // All local notebooks, docs, and edits remain 100% intact
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('10');
    expect((screen.getByLabelText('Document Title') as HTMLInputElement).value).toBe(
      'Offline Preserved Zettelkasten Hub',
    );
  });

  it('supports bilingual toggle, dark/light surface toggle, and Markdown document import', () => {
    render(<App />);

    expect(document.documentElement.lang).toBe('zh-CN');
    fireEvent.click(screen.getByTestId('sy-locale-toggle'));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByTestId('sy-nav-editor')).toHaveTextContent('Editor');

    fireEvent.click(screen.getByTestId('sy-surface-toggle'));
    expect(document.documentElement.dataset.theme).toBe('dark');

    // Import Markdown document
    fireEvent.click(screen.getByTestId('sy-nav-export'));
    const importArea = screen.getByLabelText('Import Payload');
    fireEvent.change(importArea, {
      target: {
        value:
          '---\ntitle: "Imported SiYuan Research Note"\ntags: ["pkm", "import"]\n---\n\n## Key Insight\n\nLinks to [[Local-First Architecture]].',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Import Markdown as Document|导入 Markdown 为新文档/i }));
    expect(screen.getByTestId('sy-doc-count')).toHaveTextContent('11');
    expect((screen.getByLabelText('Document Title') as HTMLInputElement).value).toBe(
      'Imported SiYuan Research Note',
    );
  });
});
