export interface SiyuanNotebookView {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly closed: boolean;
  readonly sort: number;
  readonly subFileCount?: number;
}

export interface SiyuanBlockView {
  readonly id: string;
  readonly parent_id?: string;
  readonly root_id?: string;
  readonly box: string;
  readonly path?: string;
  readonly hpath: string;
  readonly content: string;
  readonly markdown?: string;
  readonly type: string;
  readonly subtype?: string;
  readonly tag?: string;
  readonly updated?: string;
}

export interface SiyuanWriteFenceToken {
  readonly sessionEpoch: number;
  readonly windowEpoch: number;
  readonly backendInstanceId: string;
  readonly workspaceDir: string;
}

export interface SiyuanWriteRequestFence {
  readonly sessionEpoch?: number;
  readonly windowEpoch?: number;
  readonly backendInstanceId?: string;
  readonly workspaceDir?: string;
  readonly expectedNotebookId?: string;
  readonly expectedParentBlockId?: string;
}

export interface SiyuanRuntimeInfo {
  readonly appUrl: string;
  readonly origin: string;
  readonly port: number;
  readonly version: string;
  readonly workspaceDir: string;
  readonly writeFence?: SiyuanWriteFenceToken | null;
}

export interface SiyuanKnowledgeSnapshot {
  readonly version: string;
  readonly notebooks: readonly SiyuanNotebookView[];
  readonly recentDocs: readonly SiyuanBlockView[];
  readonly totalBlocks: number;
  readonly workspaceDir: string;
  readonly writeFence?: SiyuanWriteFenceToken | null;
}

export interface SiyuanInsertNoteResult {
  readonly mode: 'create' | 'append';
  readonly docId?: string;
  readonly docPath?: string;
  readonly notebookId?: string;
  readonly notebookName?: string;
  readonly blockId?: string;
  readonly parentBlockId?: string;
}

interface HostApiResponse {
  readonly ok: boolean;
  readonly error?: string;
}

async function parseHostResponse<T extends HostApiResponse>(response: Response): Promise<T> {
  const payload = (await response.json()) as T;
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || `SiYuan host API error (${response.status}).`);
  }
  return payload;
}

export async function fetchSiyuanRuntimeInfo(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SiyuanRuntimeInfo> {
  const response = await fetchImpl('/api/nimi-siyuan/runtime-info', {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & SiyuanRuntimeInfo>(response);
  return {
    appUrl: data.appUrl,
    origin: data.origin,
    port: data.port,
    version: data.version,
    workspaceDir: data.workspaceDir,
    ...(data.writeFence !== undefined ? { writeFence: data.writeFence } : {}),
  };
}

export async function fetchSiyuanKnowledgeSnapshot(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SiyuanKnowledgeSnapshot> {
  const response = await fetchImpl('/api/nimi-siyuan/knowledge-snapshot', {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & SiyuanKnowledgeSnapshot>(response);
  return {
    version: data.version,
    notebooks: Array.isArray(data.notebooks) ? data.notebooks : [],
    recentDocs: Array.isArray(data.recentDocs) ? data.recentDocs : [],
    totalBlocks: typeof data.totalBlocks === 'number' ? data.totalBlocks : 0,
    workspaceDir: data.workspaceDir,
    ...(data.writeFence !== undefined ? { writeFence: data.writeFence } : {}),
  };
}

export async function searchSiyuanBlocks(
  params: {
    readonly query?: string;
    readonly notebookId?: string;
    readonly blockType?: string;
    readonly limit?: number;
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly SiyuanBlockView[]> {
  const response = await fetchImpl('/api/nimi-siyuan/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & { readonly blocks?: SiyuanBlockView[] }>(response);
  return Array.isArray(data.blocks) ? data.blocks : [];
}

export async function runSiyuanReadOnlySql(
  stmt: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly Record<string, unknown>[]> {
  const response = await fetchImpl('/api/nimi-siyuan/sql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stmt }),
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & { readonly rows?: Record<string, unknown>[] }>(response);
  return Array.isArray(data.rows) ? data.rows : [];
}

export async function fetchSiyuanDocContent(
  docId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ readonly hPath: string; readonly content: string }> {
  const response = await fetchImpl('/api/nimi-siyuan/doc-content', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ docId }),
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & { readonly hPath?: string; readonly content?: string }>(response);
  return {
    hPath: data.hPath ?? '',
    content: data.content ?? '',
  };
}

export async function insertSiyuanNote(
  payload: {
    readonly mode: 'create' | 'append';
    readonly notebookId?: string;
    readonly parentBlockId?: string;
    readonly title?: string;
    readonly markdown: string;
    readonly fence?: SiyuanWriteRequestFence;
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SiyuanInsertNoteResult> {
  const response = await fetchImpl('/api/nimi-siyuan/insert-note', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await parseHostResponse<HostApiResponse & SiyuanInsertNoteResult>(response);
  return {
    mode: data.mode,
    docId: data.docId,
    docPath: data.docPath,
    notebookId: data.notebookId,
    notebookName: data.notebookName,
    blockId: data.blockId,
    parentBlockId: data.parentBlockId,
  };
}

export async function openSiyuanWorkspaceDir(fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl('/api/nimi-siyuan/open-workspace-dir', {
    method: 'POST',
  });
  await parseHostResponse<HostApiResponse>(response);
}
