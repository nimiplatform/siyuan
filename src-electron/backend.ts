import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface SiyuanNotebook {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly sort: number;
  readonly sortMode: number;
  readonly closed: boolean;
  readonly subFileCount?: number;
  readonly encrypted?: boolean;
  readonly unlocked?: boolean;
}

export interface SiyuanBlockRow {
  readonly id: string;
  readonly parent_id?: string;
  readonly root_id?: string;
  readonly box: string;
  readonly path?: string;
  readonly hpath: string;
  readonly name?: string;
  readonly alias?: string;
  readonly memo?: string;
  readonly tag?: string;
  readonly content: string;
  readonly markdown?: string;
  readonly type: string;
  readonly subtype?: string;
  readonly created?: string;
  readonly updated?: string;
}

export interface SiyuanSearchBlock {
  readonly id: string;
  readonly rootID: string;
  readonly parentID: string;
  readonly box: string;
  readonly path: string;
  readonly hPath: string;
  readonly content: string;
  readonly markdown: string;
  readonly type: string;
  readonly subType: string;
  readonly tag: string;
}

export interface SiyuanKnowledgeSnapshot {
  readonly version: string;
  readonly notebooks: readonly SiyuanNotebook[];
  readonly recentDocs: readonly SiyuanBlockRow[];
  readonly totalBlocks: number;
  readonly workspaceDir: string;
}

export interface SiyuanReadyInfo {
  readonly origin: string;
  readonly host: string;
  readonly port: number;
  readonly appUrl: string;
  readonly version: string;
  readonly workspaceDir: string;
  readonly homeDir: string;
  readonly workingDir: string;
  readonly pid: number;
}

export interface SiyuanBackendOptions {
  readonly appRoot: string;
  readonly userDataDir: string;
  readonly packaged: boolean;
  readonly startupTimeoutMs?: number;
  readonly workspaceDir?: string;
  readonly homeDir?: string;
  readonly binaryPath?: string;
  readonly workingDir?: string;
}

export interface SiyuanSearchBlocksFilter {
  readonly query?: string;
  readonly notebookId?: string;
  readonly blockType?: string;
  readonly limit?: number;
}

interface SiyuanApiEnvelope<T> {
  readonly code: number;
  readonly msg: string;
  readonly data: T;
}

const VALID_SIYUAN_ID_RE = /^[0-9]{14}-[0-9a-z]{7}$/u;
const ALLOWED_BLOCK_TYPES = new Set([
  'd',
  'h',
  'p',
  'l',
  'i',
  'c',
  'b',
  'm',
  't',
  's',
  'tb',
  'html',
  'query_embed',
  'av',
]);

export function isNimiSiyuanApiPath(pathname: string): boolean {
  return pathname === '/api/nimi-siyuan' || pathname.startsWith('/api/nimi-siyuan/');
}

export function isValidSiyuanId(value: string): boolean {
  return VALID_SIYUAN_ID_RE.test(value);
}

export function isAllowedBlockType(value: string): boolean {
  return ALLOWED_BLOCK_TYPES.has(value);
}

export function escapeSqlStringLiteral(value: string): string {
  return value.replaceAll('\0', '').replaceAll("'", "''");
}

export function validateReadOnlySelectSql(rawSql: string): string {
  const trimmed = rawSql.trim();
  if (!trimmed) {
    throw new Error('SQL query cannot be empty.');
  }
  if (trimmed.length > 2000) {
    throw new Error('SQL query exceeds maximum length of 2000 characters.');
  }
  if (trimmed.includes(';')) {
    throw new Error('Multiple SQL statements and semicolons are not permitted.');
  }
  if (!/^select\s+/iu.test(trimmed)) {
    throw new Error('Only read-only SELECT queries are allowed.');
  }
  const forbidden = /\b(insert|update|delete|drop|alter|create|replace|pragma|attach|detach|vacuum|reindex|begin|commit|rollback)\b/iu;
  if (forbidden.test(trimmed)) {
    throw new Error('Mutating or administrative SQL keywords are not permitted.');
  }
  return trimmed;
}

export function sanitizeDocPathSegment(title: string): string {
  const cleaned = title
    .replaceAll('\0', '')
    .replace(/[\\/:*?"<>|]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'Untitled Note';
}

export function normalizeDocPath(rawPath: string): string {
  const segments = rawPath
    .split('/')
    .map((part) => sanitizeDocPathSegment(part))
    .filter(Boolean);
  if (segments.length === 0) {
    return '/Untitled Note';
  }
  return `/${segments.join('/')}`;
}

export function stripElectronFromUserAgent(userAgent: string): string {
  if (!userAgent) {
    return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  }
  return userAgent
    .replace(/\s*Electron\/[^\s]+/giu, '')
    .replace(/\s*siyuan-nimi-shell\/[^\s]+/giu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

export function mergeSiyuanCookieHeader(existingCookie: string | undefined, sessionCookiePair: string): string {
  const pairs = new Map<string, string>();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const name = part.slice(0, idx).trim();
        const value = part.slice(idx + 1).trim();
        if (name) {
          pairs.set(name, value);
        }
      }
    }
  }
  const eq = sessionCookiePair.indexOf('=');
  if (eq > 0) {
    pairs.set(sessionCookiePair.slice(0, eq).trim(), sessionCookiePair.slice(eq + 1).trim());
  }
  pairs.set('siyuan-desktop-mode', 'true');
  return Array.from(pairs.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

function extractSiyuanSessionCookie(headers: Headers): string | null {
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const first = raw.split(';', 1)[0]?.trim() ?? '';
    if (first.startsWith('siyuan=')) {
      return first;
    }
  }
  const fallback = headers.get('set-cookie');
  if (fallback) {
    const match = fallback.match(/\bsiyuan=([^;,\s]+)/u);
    if (match?.[1]) {
      return `siyuan=${match[1]}`;
    }
  }
  return null;
}

function selectEphemeralLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => {
        if (!boundPort) {
          reject(new Error('Unable to allocate an ephemeral loopback port for SiYuan kernel.'));
          return;
        }
        resolve(boundPort);
      });
    });
  });
}

function buildKernelEnv(baseEnv: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const localAppData = baseEnv.LOCALAPPDATA
    || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Local') : undefined);
  return {
    HOME: baseEnv.HOME || os.homedir(),
    USERPROFILE: baseEnv.USERPROFILE || os.homedir(),
    SYSTEMROOT: baseEnv.SYSTEMROOT,
    TEMP: baseEnv.TEMP || os.tmpdir(),
    TMP: baseEnv.TMP || os.tmpdir(),
    TMPDIR: baseEnv.TMPDIR || os.tmpdir(),
    PATH: baseEnv.PATH,
    TZ: baseEnv.TZ,
    ...(localAppData ? { LOCALAPPDATA: localAppData } : {}),
  };
}

async function waitForKernelBootReady(
  origin: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const bootUrl = `${origin}/api/system/bootProgress`;

  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      const response = await fetch(bootUrl, {
        method: 'GET',
        headers: { Origin: origin },
        signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
      });
      if (response.ok) {
        const payload = (await response.json()) as SiyuanApiEnvelope<{ progress?: number } | null>;
        if (payload.code === 0 && typeof payload.data?.progress === 'number' && payload.data.progress >= 100) {
          return;
        }
      }
    } catch {
      // Kernel is still booting; retry briefly.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  throw new Error(`SiYuan kernel did not reach bootProgress=100 at ${bootUrl} within ${timeoutMs}ms.`);
}

export interface SiyuanBlockLocation {
  readonly id: string;
  readonly box: string;
  readonly root_id: string;
}

export interface SiyuanBacklinkDocItem {
  readonly id?: string;
  readonly box?: string;
  readonly hpath?: string;
  readonly name?: string;
  readonly blocks?: readonly unknown[];
}

export interface SiyuanBacklinkList {
  readonly box: string;
  readonly backlinks: readonly SiyuanBacklinkDocItem[];
  readonly linkRefsCount: number;
  readonly backmentions: readonly SiyuanBacklinkDocItem[];
  readonly mentionsCount: number;
}

export class SiyuanBackend {
  private readonly instanceId = randomUUID();
  private child?: ChildProcessWithoutNullStreams;
  private lifetime = new AbortController();
  private ready: Promise<SiyuanReadyInfo>;
  private activeInfo?: SiyuanReadyInfo;
  private sessionCookiePair?: string;
  private readonly startupTimeoutMs: number;
  private readonly workspaceDir: string;
  private readonly homeDir: string;
  private stopPromise?: Promise<void>;

  constructor(private readonly options: SiyuanBackendOptions) {
    this.startupTimeoutMs = options.startupTimeoutMs ?? 45_000;
    this.workspaceDir = path.resolve(options.workspaceDir ?? path.join(options.userDataDir, 'siyuan-workspace'));
    this.homeDir = path.resolve(options.homeDir ?? path.join(options.userDataDir, 'siyuan-home'));
    this.ready = this.start();
    this.ready.catch(() => {
      void this.stop();
    });
  }

  resolveBinaryPath(): string {
    if (this.options.binaryPath) {
      return path.resolve(this.options.binaryPath);
    }
    const exeName = process.platform === 'win32' ? 'siyuan-kernel.exe' : 'siyuan-kernel';
    if (this.options.packaged) {
      const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? this.options.appRoot;
      return path.join(resourcesPath, 'siyuan-runtime', 'kernel', exeName);
    }
    return path.join(this.options.appRoot, 'dist-electron', 'bin', exeName);
  }

  resolveWorkingDir(): string {
    if (this.options.workingDir) {
      return path.resolve(this.options.workingDir);
    }
    if (this.options.packaged) {
      const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? this.options.appRoot;
      return path.join(resourcesPath, 'siyuan-runtime');
    }
    return path.join(this.options.appRoot, 'app');
  }

  getInstanceId(): string {
    return this.instanceId;
  }

  getWorkspaceDir(): string {
    return this.workspaceDir;
  }

  getHomeDir(): string {
    return this.homeDir;
  }

  getOrigin(): string | null {
    return this.activeInfo?.origin ?? null;
  }

  getHost(): string | null {
    return this.activeInfo?.host ?? null;
  }

  getPid(): number | null {
    return this.child?.pid ?? this.activeInfo?.pid ?? null;
  }

  getSessionCookiePair(): string | null {
    return this.sessionCookiePair ?? null;
  }

  private async start(): Promise<SiyuanReadyInfo> {
    await mkdir(this.workspaceDir, { recursive: true, mode: 0o700 });
    await mkdir(this.homeDir, { recursive: true, mode: 0o700 });
    this.lifetime.signal.throwIfAborted();

    const binaryPath = this.resolveBinaryPath();
    if (!existsSync(binaryPath)) {
      throw new Error(
        `SiYuan Go kernel binary not found at ${binaryPath}. Run "pnpm run build:backend" first.`,
      );
    }

    const workingDir = this.resolveWorkingDir();
    const langsDir = path.join(workingDir, 'appearance', 'langs');
    const desktopIndex = path.join(workingDir, 'stage', 'build', 'desktop', 'index.html');
    if (!existsSync(langsDir) || !existsSync(desktopIndex)) {
      throw new Error(
        `SiYuan runtime assets incomplete under ${workingDir}. Run "pnpm run build:upstream-app" first.`,
      );
    }

    const port = await selectEphemeralLoopbackPort();
    this.lifetime.signal.throwIfAborted();

    const accessAuthCode = randomBytes(24).toString('hex');
    const host = `127.0.0.1:${port}`;
    const origin = `http://${host}`;

    const args = [
      'serve',
      '--home-dir', this.homeDir,
      '--workspace', this.workspaceDir,
      '--wd', workingDir,
      '--port', String(port),
      '--fixed-port=false',
      '--accessAuthCode', accessAuthCode,
      '--mode', 'prod',
    ];

    const child = spawn(binaryPath, args, {
      cwd: workingDir,
      stdio: 'pipe',
      windowsHide: true,
      env: buildKernelEnv(),
    });
    this.child = child;

    let recentLogs = '';
    const captureLog = (chunk: Buffer) => {
      recentLogs = `${recentLogs}${chunk.toString('utf8')}`.slice(-3000);
    };
    child.stderr.on('data', captureLog);
    child.stdout.on('data', captureLog);

    const processExitController = new AbortController();
    let exitError: Error | null = null;

    child.once('error', (error) => {
      exitError = error;
      processExitController.abort();
    });
    child.once('exit', (code, signal) => {
      exitError = new Error(
        `SiYuan kernel exited unexpectedly (${signal || `code ${String(code)}`}).${recentLogs ? `\n${recentLogs}` : ''}`,
      );
      processExitController.abort();
    });

    const bootSignal = AbortSignal.any([this.lifetime.signal, processExitController.signal]);
    try {
      await waitForKernelBootReady(origin, bootSignal, this.startupTimeoutMs);

      const loginResp = await fetch(`${origin}/api/system/loginAuth`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
        },
        body: JSON.stringify({
          authCode: accessAuthCode,
          rememberMe: true,
        }),
        signal: AbortSignal.any([bootSignal, AbortSignal.timeout(5000)]),
      });

      if (!loginResp.ok) {
        throw new Error(`SiYuan loginAuth failed with HTTP ${loginResp.status}.`);
      }
      const loginJson = (await loginResp.json()) as SiyuanApiEnvelope<unknown>;
      if (loginJson.code !== 0) {
        throw new Error(`SiYuan loginAuth rejected: ${loginJson.msg || `code ${loginJson.code}`}`);
      }

      const cookiePair = extractSiyuanSessionCookie(loginResp.headers);
      if (!cookiePair) {
        throw new Error('SiYuan loginAuth succeeded but did not issue a siyuan session cookie.');
      }
      this.sessionCookiePair = cookiePair;

      const versionResp = await this.rawKernelApi<string>(origin, cookiePair, '/api/system/version', {}, bootSignal);
      const version = typeof versionResp === 'string' && versionResp.trim() ? versionResp.trim() : '3.9.0';

      const info: SiyuanReadyInfo = {
        origin,
        host,
        port,
        appUrl: `${origin}/stage/build/desktop/`,
        version,
        workspaceDir: this.workspaceDir,
        homeDir: this.homeDir,
        workingDir,
        pid: child.pid ?? 0,
      };
      this.activeInfo = info;
      return info;
    } catch (error) {
      if (exitError) {
        throw exitError;
      }
      throw error;
    }
  }

  async waitForReady(): Promise<SiyuanReadyInfo> {
    return this.ready;
  }

  private async rawKernelApi<T>(
    origin: string,
    cookiePair: string,
    pathname: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const effectiveSignal = signal
      ? AbortSignal.any([this.lifetime.signal, signal, AbortSignal.timeout(15_000)])
      : AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15_000)]);

    const response = await fetch(`${origin}${pathname}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        Cookie: mergeSiyuanCookieHeader(undefined, cookiePair),
      },
      body: JSON.stringify(body ?? {}),
      signal: effectiveSignal,
    });

    const text = await response.text();
    let parsed: SiyuanApiEnvelope<T>;
    try {
      parsed = JSON.parse(text) as SiyuanApiEnvelope<T>;
    } catch {
      throw new Error(`SiYuan kernel ${pathname} returned non-JSON (${response.status}): ${text.slice(0, 200)}`);
    }
    if (!response.ok || parsed.code !== 0) {
      throw new Error(parsed.msg || `SiYuan kernel ${pathname} failed (HTTP ${response.status}, code ${parsed.code}).`);
    }
    return parsed.data;
  }

  async callKernelApi<T>(pathname: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const info = await this.ready;
    if (!this.sessionCookiePair) {
      throw new Error('SiYuan kernel session is not authenticated.');
    }
    return this.rawKernelApi<T>(info.origin, this.sessionCookiePair, pathname, body, signal);
  }

  async getVersion(signal?: AbortSignal): Promise<string> {
    return this.callKernelApi<string>('/api/system/version', {}, signal);
  }

  async listNotebooks(signal?: AbortSignal): Promise<SiyuanNotebook[]> {
    const data = await this.callKernelApi<{ notebooks?: SiyuanNotebook[] } | null>(
      '/api/notebook/lsNotebooks',
      {},
      signal,
    );
    return Array.isArray(data?.notebooks) ? data.notebooks : [];
  }

  async createNotebook(name: string, signal?: AbortSignal): Promise<SiyuanNotebook> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Notebook name is required.');
    }
    const data = await this.callKernelApi<{ notebook?: SiyuanNotebook }>(
      '/api/notebook/createNotebook',
      { name: trimmed },
      signal,
    );
    if (!data?.notebook) {
      throw new Error('SiYuan did not return created notebook metadata.');
    }
    return data.notebook;
  }

  async querySql<T = SiyuanBlockRow>(stmt: string, signal?: AbortSignal): Promise<T[]> {
    const safeSql = validateReadOnlySelectSql(stmt);
    const data = await this.callKernelApi<T[] | null>('/api/query/sql', { stmt: safeSql }, signal);
    return Array.isArray(data) ? data : [];
  }

  async searchBlocks(filter: SiyuanSearchBlocksFilter = {}, signal?: AbortSignal): Promise<SiyuanBlockRow[]> {
    const conditions: string[] = [];

    if (filter.notebookId !== undefined) {
      const boxId = filter.notebookId.trim();
      if (!isValidSiyuanId(boxId)) {
        throw new Error('Invalid SiYuan notebook ID.');
      }
      conditions.push(`box = '${boxId}'`);
    }

    if (filter.blockType !== undefined) {
      const bType = filter.blockType.trim();
      if (!isAllowedBlockType(bType)) {
        throw new Error('Unsupported SiYuan block type.');
      }
      conditions.push(`type = '${bType}'`);
    }

    if (filter.query !== undefined && filter.query.trim()) {
      const escaped = escapeSqlStringLiteral(filter.query.trim());
      conditions.push(`(content LIKE '%${escaped}%' OR markdown LIKE '%${escaped}%' OR hpath LIKE '%${escaped}%' OR tag LIKE '%${escaped}%')`);
    }

    const limit = Math.max(1, Math.min(100, Math.floor(filter.limit ?? 30)));
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `SELECT id, parent_id, root_id, box, path, hpath, name, alias, memo, tag, content, markdown, type, subtype, created, updated FROM blocks ${whereClause} ORDER BY updated DESC LIMIT ${limit}`;
    return this.querySql<SiyuanBlockRow>(sql, signal);
  }

  async fullTextSearchBlocks(
    query: string,
    options: { notebookId?: string; pageSize?: number } = {},
    signal?: AbortSignal,
  ): Promise<SiyuanSearchBlock[]> {
    const body: Record<string, unknown> = {
      query,
      method: 0,
      page: 1,
      pageSize: Math.max(1, Math.min(100, options.pageSize ?? 24)),
      orderBy: 7,
      groupBy: 0,
    };
    if (options.notebookId) {
      body.notebook = options.notebookId;
    }
    const data = await this.callKernelApi<{ blocks?: SiyuanSearchBlock[] } | null>(
      '/api/search/fullTextSearchBlock',
      body,
      signal,
    );
    return Array.isArray(data?.blocks) ? data.blocks : [];
  }

  async createDocWithMd(
    notebookId: string,
    docPath: string,
    markdown: string,
    signal?: AbortSignal,
  ): Promise<string> {
    if (!isValidSiyuanId(notebookId)) {
      throw new Error('Invalid SiYuan notebook ID.');
    }
    const normalizedPath = normalizeDocPath(docPath);
    // Newly created/mounted notebooks run box.Index() asynchronously in SiYuan's index queue;
    // retry briefly if the kernel reports transient "document metadata is not ready".
    const maxAttempts = 25;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      signal?.throwIfAborted();
      try {
        const docId = await this.callKernelApi<string>(
          '/api/filetree/createDocWithMd',
          {
            notebook: notebookId,
            path: normalizedPath,
            markdown,
          },
          signal,
        );
        if (typeof docId !== 'string' || !docId.trim()) {
          throw new Error('SiYuan did not return a document ID from createDocWithMd.');
        }
        return docId.trim();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (attempt < maxAttempts && /document metadata is not ready/iu.test(msg)) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          continue;
        }
        throw error;
      }
    }
    throw new Error('SiYuan notebook metadata did not become ready in time.');
  }

  async appendBlock(
    parentId: string,
    markdown: string,
    signal?: AbortSignal,
  ): Promise<{ readonly blockId: string; readonly parentId: string }> {
    if (!isValidSiyuanId(parentId)) {
      throw new Error('Invalid SiYuan parent block ID.');
    }
    const transactions = await this.callKernelApi<
      Array<{ doOperations?: Array<{ id?: string; parentID?: string }> }>
    >(
      '/api/block/appendBlock',
      {
        dataType: 'markdown',
        data: markdown,
        parentID: parentId,
      },
      signal,
    );
    const firstOp = Array.isArray(transactions)
      ? transactions[0]?.doOperations?.[0]
      : undefined;
    return {
      blockId: firstOp?.id ?? '',
      parentId: firstOp?.parentID ?? parentId,
    };
  }

  async updateBlock(
    blockId: string,
    markdown: string,
    signal?: AbortSignal,
  ): Promise<{ readonly blockId: string }> {
    if (!isValidSiyuanId(blockId)) {
      throw new Error('Invalid SiYuan block ID.');
    }
    await this.callKernelApi<unknown>(
      '/api/block/updateBlock',
      {
        id: blockId,
        dataType: 'markdown',
        data: markdown,
      },
      signal,
    );
    return { blockId };
  }

  async getBlockKramdown(
    blockId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly id: string; readonly kramdown: string }> {
    if (!isValidSiyuanId(blockId)) {
      throw new Error('Invalid SiYuan block ID.');
    }
    const data = await this.callKernelApi<{ id?: string; kramdown?: string }>(
      '/api/block/getBlockKramdown',
      { id: blockId },
      signal,
    );
    return {
      id: data?.id ?? blockId,
      kramdown: data?.kramdown ?? '',
    };
  }

  async getBacklinks(
    defBlockId: string,
    signal?: AbortSignal,
  ): Promise<SiyuanBacklinkList> {
    if (!isValidSiyuanId(defBlockId)) {
      throw new Error('Invalid SiYuan block ID.');
    }
    const data = await this.callKernelApi<{
      box?: string;
      backlinks?: SiyuanBacklinkDocItem[];
      linkRefsCount?: number;
      backmentions?: SiyuanBacklinkDocItem[];
      mentionsCount?: number;
    } | null>(
      '/api/ref/getBacklink2',
      {
        id: defBlockId,
        k: '',
        mk: '',
      },
      signal,
    );
    return {
      box: typeof data?.box === 'string' ? data.box : '',
      backlinks: Array.isArray(data?.backlinks) ? data.backlinks : [],
      linkRefsCount: typeof data?.linkRefsCount === 'number' ? data.linkRefsCount : 0,
      backmentions: Array.isArray(data?.backmentions) ? data.backmentions : [],
      mentionsCount: typeof data?.mentionsCount === 'number' ? data.mentionsCount : 0,
    };
  }

  async getBlockLocation(
    blockId: string,
    signal?: AbortSignal,
  ): Promise<SiyuanBlockLocation | null> {
    if (!isValidSiyuanId(blockId)) {
      throw new Error('Invalid SiYuan block ID.');
    }
    const rows = await this.querySql<SiyuanBlockLocation>(
      `SELECT id, box, root_id FROM blocks WHERE id = '${blockId}' LIMIT 1`,
      signal,
    );
    return rows[0] ?? null;
  }

  async assertBlockInNotebook(
    blockId: string,
    expectedNotebookId: string,
    signal?: AbortSignal,
  ): Promise<SiyuanBlockLocation> {
    if (!isValidSiyuanId(blockId)) {
      throw new Error('Invalid SiYuan target block ID.');
    }
    if (!isValidSiyuanId(expectedNotebookId)) {
      throw new Error('Invalid SiYuan expected notebook ID.');
    }
    const maxAttempts = 10;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      signal?.throwIfAborted();
      const location = await this.getBlockLocation(blockId, signal);
      if (location) {
        if (location.box !== expectedNotebookId) {
          throw new Error(
            `Write fence mismatch: block "${blockId}" belongs to notebook "${location.box}", not expected notebook "${expectedNotebookId}".`,
          );
        }
        return location;
      }
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    throw new Error(`Write fence verification failed: target block "${blockId}" was not found in notebook "${expectedNotebookId}".`);
  }

  async exportDocMarkdown(
    docId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly hPath: string; readonly content: string }> {
    if (!isValidSiyuanId(docId)) {
      throw new Error('Invalid SiYuan document ID.');
    }
    const data = await this.callKernelApi<{ hPath?: string; content?: string }>(
      '/api/export/exportMdContent',
      { id: docId },
      signal,
    );
    return {
      hPath: data?.hPath ?? '',
      content: data?.content ?? '',
    };
  }

  async ensureWritableNotebook(preferredNotebookId?: string, signal?: AbortSignal): Promise<SiyuanNotebook> {
    const notebooks = await this.listNotebooks(signal);
    if (preferredNotebookId) {
      const matched = notebooks.find((item) => item.id === preferredNotebookId);
      if (!matched) {
        throw new Error(`SiYuan notebook "${preferredNotebookId}" was not found.`);
      }
      if (matched.closed) {
        throw new Error(`SiYuan notebook "${matched.name}" is closed.`);
      }
      return matched;
    }
    const firstOpen = notebooks.find((item) => !item.closed);
    if (firstOpen) {
      return firstOpen;
    }
    return this.createNotebook('Notes', signal);
  }

  async getKnowledgeSnapshot(signal?: AbortSignal): Promise<SiyuanKnowledgeSnapshot> {
    const info = await this.waitForReady();
    const [notebooks, recentDocs, countRows] = await Promise.all([
      this.listNotebooks(signal),
      this.querySql<SiyuanBlockRow>(
        "SELECT id, parent_id, root_id, box, path, hpath, content, type, updated FROM blocks WHERE type = 'd' ORDER BY updated DESC LIMIT 80",
        signal,
      ),
      this.querySql<{ count?: number }>('SELECT COUNT(*) AS count FROM blocks', signal),
    ]);
    const totalBlocks = typeof countRows[0]?.count === 'number' ? countRows[0].count : 0;
    return {
      version: info.version,
      notebooks,
      recentDocs,
      totalBlocks,
      workspaceDir: this.workspaceDir,
    };
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    this.stopPromise = this.performStop();
    return this.stopPromise;
  }

  private async performStop(): Promise<void> {
    const child = this.child;
    const origin = this.activeInfo?.origin;
    const cookiePair = this.sessionCookiePair;

    // Immediately abort all in-flight kernel calls and revoke active endpoints/cookies
    // BEFORE waiting on graceful kernel shutdown so zero stale writes can slip through.
    if (!this.lifetime.signal.aborted) {
      this.lifetime.abort();
    }
    this.activeInfo = undefined;
    this.sessionCookiePair = undefined;
    this.child = undefined;

    // Attempt graceful SiYuan kernel shutdown first so SQLite WAL and index queues flush cleanly.
    if (child && child.exitCode === null && origin && cookiePair) {
      try {
        await fetch(`${origin}/api/system/exit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            Cookie: mergeSiyuanCookieHeader(undefined, cookiePair),
          },
          body: JSON.stringify({ force: true }),
          signal: AbortSignal.timeout(2500),
        });
      } catch {
        // Fallback to process termination below.
      }
    }

    if (!child || child.exitCode !== null) {
      return;
    }

    const exitedGracefully = await waitForChildExit(child, 4000);
    if (exitedGracefully) {
      return;
    }

    try {
      child.kill();
    } catch {
      // Process may already have exited.
    }

    const exitedAfterKill = await waitForChildExit(child, 2500);
    if (!exitedAfterKill && process.platform === 'win32' && child.pid) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      await waitForChildExit(child, 2000);
    }
  }
}

function waitForChildExit(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(child.exitCode !== null);
    }, timeoutMs);
    child.once('exit', onExit);
  });
}
