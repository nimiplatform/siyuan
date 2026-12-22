import {
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
} from '@nimiplatform/app-shell';
import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk';
import type { SiyuanBlockView, SiyuanKnowledgeSnapshot } from './siyuan-api.js';

export const ASSISTANT_SLOT_ID = 'assistant';

export type CopilotTaskMode = 'qa' | 'summarize' | 'draft' | 'sql';

export type CopilotRunResult =
  | { readonly status: 'completed'; readonly text: string; readonly viewKey?: string }
  | { readonly status: 'canceled'; readonly text: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly text: string };

export interface CopilotPromptContext {
  readonly mode: CopilotTaskMode;
  readonly snapshot: SiyuanKnowledgeSnapshot;
  readonly matchedBlocks: readonly SiyuanBlockView[];
  readonly selectedDocTitle?: string;
  readonly selectedDocMarkdown?: string;
  readonly userPrompt: string;
}

export function extractSqlFromCopilotOutput(text: string): string | null {
  const fenced = text.match(/```(?:sql)?\s*\r?\n([\s\S]*?)```/iu);
  const candidate = (fenced?.[1] ?? text).trim();
  const selectLine = candidate
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('--'))
    .join(' ')
    .replace(/;+$/u, '')
    .trim();
  if (/^select\s+/iu.test(selectLine)) {
    return selectLine;
  }
  return null;
}

export function buildCopilotMessages(ctx: CopilotPromptContext): NimiLocalAppTextMessage[] {
  const notebookLines = ctx.snapshot.notebooks.length > 0
    ? ctx.snapshot.notebooks.map(
      (nb) => `- ${nb.name} (id=${nb.id}${nb.closed ? ', closed' : ''})`,
    )
    : ['(No notebooks created yet)'];

  const recentDocLines = ctx.snapshot.recentDocs.slice(0, 20).map(
    (doc) => `- ${doc.hpath || doc.content || doc.id} [doc_id=${doc.id}, box=${doc.box}]`,
  );

  const matchedBlockLines = ctx.matchedBlocks.slice(0, 24).map((block) => {
    const snippet = (block.markdown || block.content || '').replace(/\s+/gu, ' ').trim().slice(0, 280);
    return `- ((${block.id})) [${block.type}] ${block.hpath}: ${snippet}`;
  });

  const modeInstructions: Record<CopilotTaskMode, string> = {
    qa: 'Answer the user question strictly grounded in the live SiYuan workspace notebooks, documents, and indexed blocks provided below. Cite supporting SiYuan Block IDs using ((block-id "label")) notation when present, and clearly note if the workspace does not yet contain the requested information.',
    summarize: 'Produce a structured, concise Markdown summary of the selected SiYuan document with Key Takeaways, Action Items, and suggested backlink concepts. Stay faithful to the actual document content provided.',
    draft: 'Draft a clean, structured SiYuan Markdown note or block outline ready to insert directly into the user workspace. Use clear headings, concise bullet points, and cite relevant existing SiYuan blocks with ((block-id "label")) where helpful.',
    sql: 'Help the user write a valid read-only SQLite SELECT query against the SiYuan `blocks` table (columns: id, parent_id, root_id, box, path, hpath, name, alias, memo, tag, content, markdown, type, subtype, created, updated). Block types include d=document, h=heading, p=paragraph, l=list, i=list item, c=code, b=blockquote, m=math, t=table. Return the exact executable SELECT query inside a single ```sql code block followed by a brief 1-2 line explanation.',
  };

  const systemLines = [
    'You are the SiYuan Knowledge Copilot running inside the user\'s local SiYuan workspace.',
    modeInstructions[ctx.mode],
    '',
    `Workspace Overview: SiYuan Kernel v${ctx.snapshot.version}, ${ctx.snapshot.notebooks.length} notebook(s), ${ctx.snapshot.totalBlocks} indexed block(s).`,
    '',
    'Notebooks:',
    ...notebookLines,
  ];

  if (recentDocLines.length > 0) {
    systemLines.push('', 'Recent Documents:', ...recentDocLines);
  }

  if (matchedBlockLines.length > 0) {
    systemLines.push('', 'Live Indexed Blocks Retrieved From SiYuan SQLite:', ...matchedBlockLines);
  }

  if (ctx.selectedDocMarkdown?.trim()) {
    systemLines.push(
      '',
      `Selected Document (${ctx.selectedDocTitle || 'Active Note'}):`,
      ctx.selectedDocMarkdown.trim().slice(0, 8000),
    );
  }

  return [
    { role: 'system', text: systemLines.join('\n') },
    { role: 'user', text: ctx.userPrompt.trim() },
  ];
}

export async function runCopilotStream(options: {
  readonly context: CopilotPromptContext;
  readonly signal?: AbortSignal;
  readonly shouldContinue?: () => boolean;
  readonly onDelta?: (accumulatedText: string) => void;
  readonly requireRuntime?: typeof requireNimiRuntime;
}): Promise<CopilotRunResult> {
  const requireRuntime = options.requireRuntime ?? requireNimiRuntime;
  const featureLabel: Record<CopilotTaskMode, string> = {
    qa: 'Knowledge Base Q&A',
    summarize: 'Document Summarization',
    draft: 'Markdown Note Drafting',
    sql: 'SiYuan SQL Query Helper',
  };

  if (options.signal?.aborted || options.shouldContinue?.() === false) {
    return { status: 'canceled', text: '' };
  }

  const runtimeResult = await requireRuntime({
    feature: featureLabel[options.context.mode],
    action: 'ai',
    slotId: ASSISTANT_SLOT_ID,
  });

  if (options.signal?.aborted || options.shouldContinue?.() === false) {
    return { status: 'canceled', text: '' };
  }

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return { status: 'connection-required', blocked: runtimeResult };
  }
  if (!runtimeResult.ok) {
    return { status: 'failed', message: 'Nimi Runtime is currently unavailable.', text: '' };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted || options.shouldContinue?.() === false) {
    return { status: 'canceled', text: '' };
  }

  const messages = buildCopilotMessages(options.context);
  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: ASSISTANT_SLOT_ID },
    messages,
    temperature: options.context.mode === 'sql' ? 0.15 : 0.35,
    maxTokens: 1600,
  });

  let accumulated = '';
  let canceled = false;

  const isFencedOut = (): boolean => canceled
    || Boolean(options.signal?.aborted)
    || scope.signal.aborted
    || options.shouldContinue?.() === false;

  const cancelStream = (): void => {
    if (canceled) return;
    canceled = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  if (isFencedOut()) {
    cancelStream();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
    return { status: 'canceled', text: '' };
  }

  try {
    for await (const event of stream) {
      if (isFencedOut()) {
        cancelStream();
        return { status: 'canceled', text: '' };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        options.onDelta?.(accumulated);
      } else if (event.type === 'failed') {
        return {
          status: 'failed',
          message: event.actionHint || event.reasonCode || 'AI generation failed.',
          text: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }
    if (isFencedOut()) {
      cancelStream();
      return { status: 'canceled', text: '' };
    }
    return { status: 'completed', text: accumulated, viewKey: scope.viewKey };
  } catch (error) {
    if (isFencedOut()) {
      return { status: 'canceled', text: '' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'AI generation failed.',
      text: accumulated,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal?.removeEventListener('abort', cancelStream);
  }
}
