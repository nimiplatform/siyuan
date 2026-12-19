import {
  extractSqlFromCopilotOutput,
  runCopilotStream,
  type CopilotTaskMode,
} from '../nimi/copilot.js';
import { attachSiyuanScopeLifecycle } from '../nimi/shell-bootstrap.js';
import {
  fetchSiyuanDocContent,
  fetchSiyuanKnowledgeSnapshot,
  fetchSiyuanRuntimeInfo,
  insertSiyuanNote,
  openSiyuanWorkspaceDir,
  runSiyuanReadOnlySql,
  searchSiyuanBlocks,
  type SiyuanKnowledgeSnapshot,
} from '../nimi/siyuan-api.js';

const SPARK_ICON_SVG = `<svg class="sy-ai-trigger-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/>
  <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>
</svg>`;

const MODE_DEFAULTS: Record<CopilotTaskMode, { readonly label: string; readonly placeholder: string; readonly defaultPrompt: string }> = {
  qa: {
    label: 'Q&A',
    placeholder: 'Ask a question grounded in your SiYuan notebooks and blocks…',
    defaultPrompt: 'Summarize the main themes across my current SiYuan notebooks and cite relevant Block IDs.',
  },
  summarize: {
    label: 'Summarize',
    placeholder: 'Optional focus for summarizing the selected SiYuan document…',
    defaultPrompt: 'Summarize this SiYuan document into key takeaways, action items, and suggested backlinks.',
  },
  draft: {
    label: 'Draft',
    placeholder: 'Describe the outline or Markdown note to draft and insert into SiYuan…',
    defaultPrompt: 'Draft a structured Zettelkasten study note with headings, key questions, and next steps.',
  },
  sql: {
    label: 'SQL',
    placeholder: 'Describe what blocks you want to query in SiYuan SQLite (e.g., all headings updated today)…',
    defaultPrompt: 'Write a SQLite SELECT query to list the 20 most recently updated heading and paragraph blocks.',
  },
};

export interface SiyuanOverlayController {
  readonly openDrawer: (mode?: CopilotTaskMode) => void;
  readonly closeDrawer: () => void;
  readonly getMode: () => CopilotTaskMode;
  readonly getOutputText: () => string;
  readonly destroy: () => void;
}

export function mountSiyuanOverlayApp(
  mountPoint: HTMLElement,
  options: {
    readonly skipIframeBoot?: boolean;
    readonly requireRuntime?: Parameters<typeof runCopilotStream>[0]['requireRuntime'];
    readonly fetchImpl?: typeof fetch;
  } = {},
): SiyuanOverlayController {
  mountPoint.replaceChildren();
  const fetchImpl = options.fetchImpl ?? fetch;

  const root = document.createElement('div');
  root.className = 'sy-shell-root';

  const iframe = document.createElement('iframe');
  iframe.className = 'sy-viewport';
  iframe.dataset.testid = 'siyuan-viewport';
  iframe.title = 'SiYuan';
  iframe.allow = 'clipboard-read; clipboard-write; fullscreen';

  const bootOverlay = document.createElement('div');
  bootOverlay.className = 'sy-boot-overlay';
  if (options.skipIframeBoot) {
    bootOverlay.classList.add('is-hidden');
  }
  const spinner = document.createElement('div');
  spinner.className = 'sy-boot-spinner';
  const bootText = document.createElement('span');
  bootText.textContent = 'Starting SiYuan Go + SQLite kernel…';
  bootOverlay.append(spinner, bootText);

  // Subtle floating trigger button only — no permanent Nimi status bars or model pills.
  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'sy-ai-trigger';
  triggerBtn.dataset.testid = 'nimi-siyuan-copilot-btn';
  triggerBtn.setAttribute('aria-label', 'Open Knowledge Copilot');
  triggerBtn.setAttribute('aria-expanded', 'false');
  triggerBtn.title = 'Knowledge Copilot (Alt+K)';
  triggerBtn.innerHTML = `${SPARK_ICON_SVG}<span>Copilot</span>`;

  const backdrop = document.createElement('div');
  backdrop.className = 'sy-ai-backdrop';

  const drawer = document.createElement('aside');
  drawer.className = 'sy-ai-drawer';
  drawer.dataset.testid = 'nimi-siyuan-copilot-drawer';
  drawer.setAttribute('aria-label', 'Knowledge Copilot');
  drawer.setAttribute('aria-hidden', 'true');

  const header = document.createElement('div');
  header.className = 'sy-ai-header';
  const headerLeft = document.createElement('div');
  const titleEl = document.createElement('h2');
  titleEl.className = 'sy-ai-title';
  titleEl.textContent = 'Knowledge Copilot';
  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'sy-ai-subtitle';
  subtitleEl.textContent = 'Grounded in your live local SiYuan SQLite workspace on demand.';
  headerLeft.append(titleEl, subtitleEl);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sy-ai-close';
  closeBtn.dataset.testid = 'nimi-siyuan-copilot-close';
  closeBtn.setAttribute('aria-label', 'Close Knowledge Copilot');
  closeBtn.textContent = '×';
  header.append(headerLeft, closeBtn);

  // Mode tabs
  const tabs = document.createElement('div');
  tabs.className = 'sy-ai-tabs';
  tabs.setAttribute('role', 'tablist');
  const tabButtons = new Map<CopilotTaskMode, HTMLButtonElement>();
  for (const mode of ['qa', 'summarize', 'draft', 'sql'] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sy-ai-tab${mode === 'qa' ? ' is-active' : ''}`;
    btn.dataset.testid = `nimi-siyuan-tab-${mode}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', mode === 'qa' ? 'true' : 'false');
    btn.textContent = MODE_DEFAULTS[mode].label;
    tabs.appendChild(btn);
    tabButtons.set(mode, btn);
  }

  const body = document.createElement('div');
  body.className = 'sy-ai-body';

  // Workspace context controls
  const contextMeta = document.createElement('div');
  contextMeta.className = 'sy-context-meta';
  const statsSpan = document.createElement('span');
  statsSpan.dataset.testid = 'nimi-siyuan-stats';
  statsSpan.textContent = 'Connecting to SiYuan kernel…';
  const contextButtons = document.createElement('div');
  contextButtons.className = 'sy-field-row';
  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'sy-btn sy-btn-ghost';
  refreshBtn.dataset.testid = 'nimi-siyuan-refresh';
  refreshBtn.textContent = 'Refresh';
  const folderBtn = document.createElement('button');
  folderBtn.type = 'button';
  folderBtn.className = 'sy-btn sy-btn-ghost';
  folderBtn.textContent = 'Workspace';
  contextButtons.append(refreshBtn, folderBtn);
  contextMeta.append(statsSpan, contextButtons);

  // Target notebook selector
  const notebookGroup = document.createElement('div');
  notebookGroup.className = 'sy-field-group';
  const notebookLabel = document.createElement('label');
  notebookLabel.className = 'sy-field-label';
  notebookLabel.htmlFor = 'nimi-siyuan-notebook';
  notebookLabel.textContent = 'Target Notebook';
  const notebookSelect = document.createElement('select');
  notebookSelect.id = 'nimi-siyuan-notebook';
  notebookSelect.className = 'sy-select';
  notebookSelect.dataset.testid = 'nimi-siyuan-notebook';
  notebookGroup.append(notebookLabel, notebookSelect);

  // Target document selector (for Summarize & Append)
  const docGroup = document.createElement('div');
  docGroup.className = 'sy-field-group';
  const docLabel = document.createElement('label');
  docLabel.className = 'sy-field-label';
  docLabel.htmlFor = 'nimi-siyuan-doc';
  docLabel.textContent = 'Document Context / Append Target';
  const docSelect = document.createElement('select');
  docSelect.id = 'nimi-siyuan-doc';
  docSelect.className = 'sy-select';
  docSelect.dataset.testid = 'nimi-siyuan-doc';
  docGroup.append(docLabel, docSelect);

  // Search filter keyword (optional grounding filter)
  const searchGroup = document.createElement('div');
  searchGroup.className = 'sy-field-group';
  const searchLabel = document.createElement('label');
  searchLabel.className = 'sy-field-label';
  searchLabel.htmlFor = 'nimi-siyuan-search';
  searchLabel.textContent = 'SQLite Grounding Filter (optional keyword)';
  const searchInput = document.createElement('input');
  searchInput.id = 'nimi-siyuan-search';
  searchInput.type = 'text';
  searchInput.className = 'sy-input';
  searchInput.placeholder = 'Filter live SiYuan blocks by keyword or #tag…';
  searchGroup.append(searchLabel, searchInput);

  // Prompt textarea
  const promptGroup = document.createElement('div');
  promptGroup.className = 'sy-field-group';
  const promptLabel = document.createElement('label');
  promptLabel.className = 'sy-field-label';
  promptLabel.htmlFor = 'nimi-siyuan-prompt';
  promptLabel.textContent = 'Prompt';
  const promptInput = document.createElement('textarea');
  promptInput.id = 'nimi-siyuan-prompt';
  promptInput.className = 'sy-textarea';
  promptInput.dataset.testid = 'nimi-siyuan-prompt';
  promptInput.placeholder = MODE_DEFAULTS.qa.placeholder;
  promptGroup.append(promptLabel, promptInput);

  // Run / Cancel actions
  const runActions = document.createElement('div');
  runActions.className = 'sy-actions';
  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'sy-btn sy-btn-primary';
  runBtn.dataset.testid = 'nimi-siyuan-run';
  runBtn.textContent = 'Run Copilot';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sy-btn';
  cancelBtn.dataset.testid = 'nimi-siyuan-cancel';
  cancelBtn.textContent = 'Stop';
  cancelBtn.disabled = true;
  const runSqlBtn = document.createElement('button');
  runSqlBtn.type = 'button';
  runSqlBtn.className = 'sy-btn';
  runSqlBtn.dataset.testid = 'nimi-siyuan-run-sql';
  runSqlBtn.textContent = 'Run SQL Live';
  runSqlBtn.hidden = true;
  runActions.append(runBtn, cancelBtn, runSqlBtn);

  // Status banner
  const statusBanner = document.createElement('div');
  statusBanner.className = 'sy-status-banner';
  statusBanner.dataset.testid = 'nimi-siyuan-status';
  statusBanner.setAttribute('role', 'status');

  // Output box
  const outputBox = document.createElement('div');
  outputBox.className = 'sy-output-box';
  outputBox.dataset.testid = 'nimi-siyuan-output';
  const emptyHint = document.createElement('p');
  emptyHint.className = 'sy-output-empty';
  emptyHint.textContent = 'Run Knowledge Copilot on demand to answer questions, summarize documents, draft Markdown blocks, or build SQLite queries.';
  outputBox.appendChild(emptyHint);

  // Live SQL results box
  const sqlResultsBox = document.createElement('div');
  sqlResultsBox.className = 'sy-sql-results';
  sqlResultsBox.dataset.testid = 'nimi-siyuan-sql-results';

  // Write-back actions (create doc / append block)
  const insertGroup = document.createElement('div');
  insertGroup.className = 'sy-field-group';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'sy-input';
  titleInput.dataset.testid = 'nimi-siyuan-note-title';
  titleInput.placeholder = 'New SiYuan document title (for Create Note)…';
  const insertActions = document.createElement('div');
  insertActions.className = 'sy-actions';
  const createDocBtn = document.createElement('button');
  createDocBtn.type = 'button';
  createDocBtn.className = 'sy-btn';
  createDocBtn.dataset.testid = 'nimi-siyuan-create-doc';
  createDocBtn.textContent = 'Create Note in SiYuan';
  createDocBtn.disabled = true;
  const appendBtn = document.createElement('button');
  appendBtn.type = 'button';
  appendBtn.className = 'sy-btn';
  appendBtn.dataset.testid = 'nimi-siyuan-append-block';
  appendBtn.textContent = 'Append to Selected Doc';
  appendBtn.disabled = true;
  insertActions.append(createDocBtn, appendBtn);
  insertGroup.append(titleInput, insertActions);

  body.append(
    contextMeta,
    notebookGroup,
    docGroup,
    searchGroup,
    promptGroup,
    runActions,
    statusBanner,
    outputBox,
    sqlResultsBox,
    insertGroup,
  );
  drawer.append(header, tabs, body);
  root.append(iframe, bootOverlay, triggerBtn, backdrop, drawer);
  mountPoint.appendChild(root);

  let activeMode: CopilotTaskMode = 'qa';
  let drawerOpen = false;
  let outputText = '';
  let latestSnapshot: SiyuanKnowledgeSnapshot = {
    version: '3.9.0',
    notebooks: [],
    recentDocs: [],
    totalBlocks: 0,
    workspaceDir: '',
  };
  let activeRunController: AbortController | null = null;
  let destroyed = false;

  const setStatus = (message: string, tone: 'neutral' | 'error' | 'success' = 'neutral'): void => {
    statusBanner.classList.remove('is-visible', 'is-error', 'is-success');
    if (!message) {
      statusBanner.textContent = '';
      return;
    }
    statusBanner.textContent = message;
    statusBanner.classList.add('is-visible');
    if (tone === 'error') statusBanner.classList.add('is-error');
    if (tone === 'success') statusBanner.classList.add('is-success');
  };

  const renderOutput = (text: string): void => {
    outputText = text;
    outputBox.replaceChildren();
    if (!text.trim()) {
      const p = document.createElement('p');
      p.className = 'sy-output-empty';
      p.textContent = 'Run Knowledge Copilot on demand to answer questions, summarize documents, draft Markdown blocks, or build SQLite queries.';
      outputBox.appendChild(p);
    } else {
      outputBox.textContent = text;
    }
    const hasText = Boolean(text.trim());
    createDocBtn.disabled = !hasText || Boolean(activeRunController);
    appendBtn.disabled = !hasText || !docSelect.value || Boolean(activeRunController);
    runSqlBtn.hidden = activeMode !== 'sql' && !extractSqlFromCopilotOutput(text);
  };

  const populateSelectors = (snapshot: SiyuanKnowledgeSnapshot): void => {
    latestSnapshot = snapshot;
    const prevNotebook = notebookSelect.value;
    const prevDoc = docSelect.value;

    notebookSelect.replaceChildren();
    const openNotebooks = snapshot.notebooks.filter((nb) => !nb.closed);
    if (openNotebooks.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Default ("Notes" notebook will be created)';
      notebookSelect.appendChild(opt);
    } else {
      for (const nb of openNotebooks) {
        const opt = document.createElement('option');
        opt.value = nb.id;
        opt.textContent = nb.name;
        notebookSelect.appendChild(opt);
      }
      if (prevNotebook && openNotebooks.some((nb) => nb.id === prevNotebook)) {
        notebookSelect.value = prevNotebook;
      }
    }

    docSelect.replaceChildren();
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = snapshot.recentDocs.length > 0
      ? '— Select a SiYuan document (optional) —'
      : '— No documents indexed yet —';
    docSelect.appendChild(noneOpt);
    for (const doc of snapshot.recentDocs) {
      const opt = document.createElement('option');
      opt.value = doc.id;
      opt.textContent = doc.hpath || doc.content || doc.id;
      docSelect.appendChild(opt);
    }
    if (prevDoc && snapshot.recentDocs.some((doc) => doc.id === prevDoc)) {
      docSelect.value = prevDoc;
    }

    statsSpan.textContent = `v${snapshot.version} · ${openNotebooks.length} notebook(s) · ${snapshot.totalBlocks} block(s)`;
    appendBtn.disabled = !outputText.trim() || !docSelect.value || Boolean(activeRunController);
  };

  const refreshSnapshot = async (): Promise<void> => {
    try {
      const snapshot = await fetchSiyuanKnowledgeSnapshot(fetchImpl);
      if (!destroyed) {
        populateSelectors(snapshot);
      }
    } catch (error) {
      if (!destroyed) {
        statsSpan.textContent = error instanceof Error ? error.message : 'Unable to query SiYuan kernel.';
      }
    }
  };

  const setMode = (mode: CopilotTaskMode): void => {
    activeMode = mode;
    for (const [tabMode, btn] of tabButtons.entries()) {
      const selected = tabMode === mode;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    promptInput.placeholder = MODE_DEFAULTS[mode].placeholder;
    runSqlBtn.hidden = mode !== 'sql' && !extractSqlFromCopilotOutput(outputText);
  };

  const openDrawer = (mode?: CopilotTaskMode): void => {
    if (mode) {
      setMode(mode);
    }
    drawerOpen = true;
    backdrop.classList.add('is-open');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    triggerBtn.setAttribute('aria-expanded', 'true');
    void refreshSnapshot();
  };

  const closeDrawer = (): void => {
    drawerOpen = false;
    backdrop.classList.remove('is-open');
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    triggerBtn.setAttribute('aria-expanded', 'false');
  };

  const cancelActiveRun = (): void => {
    if (activeRunController) {
      activeRunController.abort();
      activeRunController = null;
    }
    runBtn.disabled = false;
    cancelBtn.disabled = true;
    createDocBtn.disabled = !outputText.trim();
    appendBtn.disabled = !outputText.trim() || !docSelect.value;
  };

  const handleRunCopilot = async (): Promise<void> => {
    if (activeRunController) {
      return;
    }
    setStatus('');
    sqlResultsBox.classList.remove('is-visible');
    sqlResultsBox.replaceChildren();

    const controller = new AbortController();
    activeRunController = controller;
    runBtn.disabled = true;
    cancelBtn.disabled = false;
    createDocBtn.disabled = true;
    appendBtn.disabled = true;

    try {
      await refreshSnapshot();
      const notebookId = notebookSelect.value || undefined;
      const filterText = searchInput.value.trim() || undefined;
      const matchedBlocks = await searchSiyuanBlocks(
        {
          query: filterText,
          notebookId,
          limit: 24,
        },
        fetchImpl,
        controller.signal,
      ).catch(() => []);

      let selectedDocTitle: string | undefined;
      let selectedDocMarkdown: string | undefined;
      if (docSelect.value) {
        const exported = await fetchSiyuanDocContent(docSelect.value, fetchImpl, controller.signal).catch(() => null);
        if (exported) {
          selectedDocTitle = exported.hPath;
          selectedDocMarkdown = exported.content;
        }
      }

      const userPrompt = promptInput.value.trim() || MODE_DEFAULTS[activeMode].defaultPrompt;
      renderOutput('');

      const result = await runCopilotStream({
        context: {
          mode: activeMode,
          snapshot: latestSnapshot,
          matchedBlocks,
          selectedDocTitle,
          selectedDocMarkdown,
          userPrompt,
        },
        signal: controller.signal,
        requireRuntime: options.requireRuntime,
        onDelta: (accumulated) => {
          if (!destroyed) {
            renderOutput(accumulated);
          }
        },
      });

      if (destroyed) {
        return;
      }

      if (result.status === 'completed') {
        renderOutput(result.text);
        setStatus('Generation completed.', 'success');
      } else if (result.status === 'connection-required') {
        const reasonHint = result.blocked.slotId
          ? `Connect Nimi PC and configure the "${result.blocked.slotId}" text generation slot in Nimi Center to run Knowledge Copilot.`
          : 'Connect Nimi PC and assign the "assistant" text generation slot in Nimi Center.';
        setStatus(reasonHint, 'error');
      } else if (result.status === 'canceled') {
        setStatus('Generation stopped.');
      } else {
        setStatus(result.message, 'error');
      }
    } catch (error) {
      if (!destroyed && !controller.signal.aborted) {
        setStatus(error instanceof Error ? error.message : 'Copilot request failed.', 'error');
      }
    } finally {
      if (activeRunController === controller) {
        activeRunController = null;
      }
      if (!destroyed) {
        runBtn.disabled = false;
        cancelBtn.disabled = true;
        createDocBtn.disabled = !outputText.trim();
        appendBtn.disabled = !outputText.trim() || !docSelect.value;
      }
    }
  };

  const handleRunSqlLive = async (): Promise<void> => {
    const stmt = extractSqlFromCopilotOutput(outputText) || extractSqlFromCopilotOutput(promptInput.value);
    if (!stmt) {
      setStatus('No read-only SELECT SQL query found in output or prompt.', 'error');
      return;
    }
    setStatus('Running read-only SQL query against live SiYuan SQLite…');
    try {
      const rows = await runSiyuanReadOnlySql(stmt, fetchImpl);
      sqlResultsBox.replaceChildren();
      sqlResultsBox.classList.add('is-visible');
      if (rows.length === 0) {
        sqlResultsBox.textContent = 'Query returned 0 rows.';
      } else {
        for (const row of rows.slice(0, 25)) {
          const item = document.createElement('div');
          item.className = 'sy-sql-row';
          const id = typeof row.id === 'string' ? row.id : '';
          const hpath = typeof row.hpath === 'string' ? row.hpath : '';
          const content = typeof row.content === 'string'
            ? row.content
            : JSON.stringify(row);
          if (id) {
            const codeEl = document.createElement('code');
            codeEl.textContent = `((${id}))`;
            item.appendChild(codeEl);
            item.appendChild(document.createTextNode(` ${hpath ? `[${hpath}] ` : ''}${content.slice(0, 160)}`));
          } else {
            item.textContent = JSON.stringify(row).slice(0, 200);
          }
          sqlResultsBox.appendChild(item);
        }
      }
      setStatus(`SQLite query returned ${rows.length} row(s).`, 'success');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'SQL query failed.', 'error');
    }
  };

  const handleInsertNote = async (mode: 'create' | 'append'): Promise<void> => {
    const markdown = outputText.trim();
    if (!markdown) {
      return;
    }
    try {
      const result = await insertSiyuanNote(
        {
          mode,
          notebookId: notebookSelect.value || undefined,
          parentBlockId: mode === 'append' ? docSelect.value : undefined,
          title: mode === 'create' ? (titleInput.value.trim() || undefined) : undefined,
          markdown,
        },
        fetchImpl,
      );
      if (result.mode === 'create') {
        setStatus(`Created SiYuan document ${result.docPath || result.docId} in "${result.notebookName || 'Notes'}".`, 'success');
      } else {
        setStatus(`Appended Markdown block (${result.blockId || 'ok'}) to selected SiYuan document.`, 'success');
      }
      await refreshSnapshot();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Failed to write note into SiYuan.', 'error');
    }
  };

  triggerBtn.addEventListener('click', () => {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  });
  closeBtn.addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', closeDrawer);
  refreshBtn.addEventListener('click', () => void refreshSnapshot());
  folderBtn.addEventListener('click', () => void openSiyuanWorkspaceDir(fetchImpl).catch(() => undefined));
  runBtn.addEventListener('click', () => void handleRunCopilot());
  cancelBtn.addEventListener('click', cancelActiveRun);
  runSqlBtn.addEventListener('click', () => void handleRunSqlLive());
  createDocBtn.addEventListener('click', () => void handleInsertNote('create'));
  appendBtn.addEventListener('click', () => void handleInsertNote('append'));
  docSelect.addEventListener('change', () => {
    appendBtn.disabled = !outputText.trim() || !docSelect.value || Boolean(activeRunController);
  });

  for (const [mode, btn] of tabButtons.entries()) {
    btn.addEventListener('click', () => setMode(mode));
  }

  const handleKeydown = (event: KeyboardEvent): void => {
    if (event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (drawerOpen) closeDrawer();
      else openDrawer();
    } else if (event.key === 'Escape' && drawerOpen) {
      closeDrawer();
    }
  };
  window.addEventListener('keydown', handleKeydown);

  const shellEl = document.querySelector('nimi-shell');
  const detachLifecycle = attachSiyuanScopeLifecycle(shellEl, {
    onTransientDisconnect: () => {
      cancelActiveRun();
    },
    onAccountRevoked: () => {
      cancelActiveRun();
      renderOutput('');
      sqlResultsBox.classList.remove('is-visible');
      sqlResultsBox.replaceChildren();
      setStatus('');
    },
  });

  // Boot the real embedded SiYuan Desktop Web iframe once kernel is ready.
  if (!options.skipIframeBoot) {
    void (async () => {
      for (let attempt = 0; attempt < 60 && !destroyed; attempt += 1) {
        try {
          const runtimeInfo = await fetchSiyuanRuntimeInfo(fetchImpl);
          if (destroyed) return;
          iframe.src = runtimeInfo.appUrl;
          iframe.addEventListener('load', () => {
            bootOverlay.classList.add('is-hidden');
          }, { once: true });
          // Safety fallback so overlay never sticks if load already completed.
          setTimeout(() => bootOverlay.classList.add('is-hidden'), 4000);
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      if (!destroyed) {
        bootText.textContent = 'SiYuan Go kernel is taking longer than expected to start.';
      }
    })();
  }

  return {
    openDrawer,
    closeDrawer,
    getMode: () => activeMode,
    getOutputText: () => outputText,
    destroy: () => {
      destroyed = true;
      cancelActiveRun();
      detachLifecycle();
      window.removeEventListener('keydown', handleKeydown);
      mountPoint.replaceChildren();
    },
  };
}
