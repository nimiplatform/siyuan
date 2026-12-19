import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, shell, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import {
  isNimiSiyuanApiPath,
  isValidSiyuanId,
  mergeSiyuanCookieHeader,
  normalizeDocPath,
  SiyuanBackend,
  stripElectronFromUserAgent,
} from './backend.js';
import { SiyuanKnowledgeCompanion } from './knowledge-companion.js';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data, and temp to the Nimi-assigned Host profile before
// any session, window, or embedded SiYuan Go kernel initializes.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.siyuan';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.siyuan';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32'
    ? 'app-icon.ico'
    : process.platform === 'darwin'
      ? 'app-icon-macos.png'
      : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) {
  throw new Error('Packaged App icon is missing.');
}
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'https://siyuan.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

let resettingRenderer = false;
let quitting = false;
let shutdownCompleted = false;
let backend: SiyuanBackend | undefined;
let knowledgeCompanion: SiyuanKnowledgeCompanion | undefined;
const allowedWindowWebContentsIds = new Set<number>();

app.setName('SiYuan');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}

const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: 'SiYuan', version: '3.9.0' },
  allowedRendererUrls,
  app,
  titleBarStyle: 'native',
  menu: {
    buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
});

protocol.registerSchemesAsPrivileged([
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function safeParseUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function jsonApiResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "sandbox; default-src 'none'",
      'x-content-type-options': 'nosniff',
    },
  });
}

function getHeaderCaseInsensitive(headers: Record<string, string>, targetName: string): { key: string; value: string } | null {
  const lower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return { key, value };
    }
  }
  return null;
}

function setHeaderCaseInsensitive(headers: Record<string, string>, name: string, value: string): void {
  const existing = getHeaderCaseInsensitive(headers, name);
  if (existing && existing.key !== name) {
    delete headers[existing.key];
  }
  headers[name] = value;
}

async function handleNimiSiyuanApi(pathname: string, request: Request): Promise<Response> {
  if (!backend) {
    return jsonApiResponse({ ok: false, error: 'Embedded SiYuan Go kernel is not running.' }, 503);
  }

  try {
    if (pathname === '/api/nimi-siyuan/runtime-info' && request.method === 'GET') {
      const info = await backend.waitForReady();
      return jsonApiResponse({
        ok: true,
        appUrl: info.appUrl,
        origin: info.origin,
        port: info.port,
        version: info.version,
        workspaceDir: info.workspaceDir,
      });
    }

    if (pathname === '/api/nimi-siyuan/knowledge-snapshot' && request.method === 'GET') {
      const snapshot = await backend.getKnowledgeSnapshot(request.signal);
      return jsonApiResponse({
        ok: true,
        ...snapshot,
      });
    }

    if (pathname === '/api/nimi-siyuan/search' && request.method === 'POST') {
      const body = (await request.json()) as {
        query?: unknown;
        notebookId?: unknown;
        blockType?: unknown;
        limit?: unknown;
      } | null;
      const query = typeof body?.query === 'string' && body.query.trim() ? body.query.trim() : undefined;
      const notebookId = typeof body?.notebookId === 'string' && body.notebookId.trim() ? body.notebookId.trim() : undefined;
      const blockType = typeof body?.blockType === 'string' && body.blockType.trim() ? body.blockType.trim() : undefined;
      const limit = typeof body?.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 24;
      const blocks = await backend.searchBlocks({ query, notebookId, blockType, limit }, request.signal);
      return jsonApiResponse({ ok: true, blocks });
    }

    if (pathname === '/api/nimi-siyuan/sql' && request.method === 'POST') {
      const body = (await request.json()) as { stmt?: unknown } | null;
      if (typeof body?.stmt !== 'string' || !body.stmt.trim()) {
        return jsonApiResponse({ ok: false, error: 'A read-only SELECT statement is required.' }, 400);
      }
      const rows = await backend.querySql(body.stmt, request.signal);
      return jsonApiResponse({ ok: true, rows });
    }

    if (pathname === '/api/nimi-siyuan/doc-content' && request.method === 'POST') {
      const body = (await request.json()) as { docId?: unknown } | null;
      if (typeof body?.docId !== 'string' || !isValidSiyuanId(body.docId.trim())) {
        return jsonApiResponse({ ok: false, error: 'Valid SiYuan document ID is required.' }, 400);
      }
      const exported = await backend.exportDocMarkdown(body.docId.trim(), request.signal);
      return jsonApiResponse({ ok: true, ...exported });
    }

    if (pathname === '/api/nimi-siyuan/insert-note' && request.method === 'POST') {
      const body = (await request.json()) as {
        mode?: unknown;
        notebookId?: unknown;
        parentBlockId?: unknown;
        title?: unknown;
        markdown?: unknown;
      } | null;
      if (typeof body?.markdown !== 'string' || !body.markdown.trim()) {
        return jsonApiResponse({ ok: false, error: 'Markdown content is required.' }, 400);
      }
      const mode = body.mode === 'append' ? 'append' : 'create';
      if (mode === 'append') {
        if (typeof body.parentBlockId !== 'string' || !isValidSiyuanId(body.parentBlockId.trim())) {
          return jsonApiResponse({ ok: false, error: 'Valid target document or block ID is required for append.' }, 400);
        }
        const appended = await backend.appendBlock(body.parentBlockId.trim(), body.markdown, request.signal);
        return jsonApiResponse({
          ok: true,
          mode: 'append',
          blockId: appended.blockId,
          parentBlockId: appended.parentId,
        });
      }

      const requestedNotebookId = typeof body.notebookId === 'string' && body.notebookId.trim()
        ? body.notebookId.trim()
        : undefined;
      const notebook = await backend.ensureWritableNotebook(requestedNotebookId, request.signal);
      const rawTitle = typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : `Copilot Note ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const docPath = normalizeDocPath(`/${rawTitle}`);
      const docId = await backend.createDocWithMd(notebook.id, docPath, body.markdown, request.signal);
      return jsonApiResponse({
        ok: true,
        mode: 'create',
        notebookId: notebook.id,
        notebookName: notebook.name,
        docPath,
        docId,
      });
    }

    if (pathname === '/api/nimi-siyuan/open-workspace-dir' && request.method === 'POST') {
      await shell.openPath(backend.getWorkspaceDir());
      return jsonApiResponse({ ok: true, workspaceDir: backend.getWorkspaceDir() });
    }

    return jsonApiResponse({ ok: false, error: 'Unknown SiYuan host API endpoint.' }, 404);
  } catch (error) {
    return jsonApiResponse(
      { ok: false, error: error instanceof Error ? error.message : 'SiYuan host API request failed.' },
      400,
    );
  }
}

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) {
    app.dock?.setIcon(windowIcon);
  }

  const renderer = new URL(rendererUrl);
  backend = new SiyuanBackend({
    appRoot,
    userDataDir: app.getPath('userData'),
    packaged: IS_PRODUCTION_BUNDLE,
  });
  void backend.waitForReady().then(
    (info) => {
      process.stdout.write(
        `[siyuan-kernel] Ready v${info.version} on ${info.origin} (pid=${info.pid}, workspace=${info.workspaceDir})\n`,
      );
    },
    (error: unknown) => {
      process.stderr.write(`[siyuan-kernel] ${error instanceof Error ? error.message : String(error)}\n`);
    },
  );

  // Inject the main-process-owned SiYuan session cookie and desktop browser headers ONLY for
  // our own BrowserWindow talking to our spawned 127.0.0.1 SiYuan kernel (both HTTP and native WebSocket /ws).
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://127.0.0.1:*/*', 'ws://127.0.0.1:*/*'] },
    (details, callback) => {
      const activeBackend = backend;
      const kernelHost = activeBackend?.getHost();
      const sessionCookie = activeBackend?.getSessionCookiePair();
      const parsed = safeParseUrl(details.url);
      if (
        !activeBackend
        || !kernelHost
        || !sessionCookie
        || !parsed
        || parsed.host !== kernelHost
        || typeof details.webContentsId !== 'number'
        || !allowedWindowWebContentsIds.has(details.webContentsId)
      ) {
        callback({ requestHeaders: details.requestHeaders });
        return;
      }

      const headers: Record<string, string> = { ...details.requestHeaders };
      const existingCookie = getHeaderCaseInsensitive(headers, 'cookie')?.value;
      setHeaderCaseInsensitive(headers, 'Cookie', mergeSiyuanCookieHeader(existingCookie, sessionCookie));
      setHeaderCaseInsensitive(headers, 'Sec-Fetch-Site', 'same-origin');

      const existingUa = getHeaderCaseInsensitive(headers, 'user-agent')?.value ?? '';
      setHeaderCaseInsensitive(headers, 'User-Agent', stripElectronFromUserAgent(existingUa));

      const kernelOrigin = activeBackend.getOrigin();
      if (kernelOrigin && (parsed.protocol === 'ws:' || parsed.pathname === '/ws')) {
        setHeaderCaseInsensitive(headers, 'Origin', kernelOrigin);
      }

      callback({ requestHeaders: headers });
    },
  );

  registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionReady: (services) => {
      knowledgeCompanion?.stop();
      if (!backend) {
        return;
      }
      const nextCompanion = new SiyuanKnowledgeCompanion(services.integration, backend);
      knowledgeCompanion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        process.stderr.write(
          `[siyuan-knowledge-companion] ${error instanceof Error ? error.message : 'Unavailable'}\n`,
        );
      });
    },
    onSessionInvalidated: () => {
      knowledgeCompanion?.stop();
      knowledgeCompanion = undefined;
      resetAccountScopedRenderer();
    },
  });

  protocol.handle(renderer.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);

    // In dev mode (http://), pass requests for the embedded SiYuan loopback kernel directly through
    // with the authenticated session cookie and same-origin fetch metadata.
    if (developmentRendererUrl && backend?.getHost() && url.host === backend.getHost()) {
      const sessionCookie = backend.getSessionCookiePair();
      const kernelOrigin = backend.getOrigin();
      if (sessionCookie && kernelOrigin) {
        const forwardedHeaders = new Headers(request.headers);
        forwardedHeaders.set('Cookie', mergeSiyuanCookieHeader(request.headers.get('cookie') ?? undefined, sessionCookie));
        forwardedHeaders.set('Sec-Fetch-Site', 'same-origin');
        forwardedHeaders.set('User-Agent', stripElectronFromUserAgent(request.headers.get('user-agent') ?? ''));
        if (forwardedHeaders.get('origin') && forwardedHeaders.get('origin') !== kernelOrigin) {
          forwardedHeaders.set('Origin', kernelOrigin);
        }
        const forwardedRequest = new Request(request, { headers: forwardedHeaders });
        return net.fetch(forwardedRequest, { bypassCustomProtocolHandlers: true });
      }
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    }

    if (url.host !== renderer.host) {
      return new Response(null, { status: 403 });
    }

    const origin = request.headers.get('origin');
    const isCrossSite = (origin && origin !== renderer.origin)
      || request.headers.get('sec-fetch-site') === 'cross-site';

    if (isNimiSiyuanApiPath(url.pathname)) {
      if (isCrossSite) {
        return new Response(null, { status: 403 });
      }
      return handleNimiSiyuanApi(url.pathname, request);
    }

    if (developmentRendererUrl) {
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    }

    const baseDir = path.join(appRoot, 'dist', 'renderer');
    const requestedPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const resolvedFile = path.resolve(baseDir, `.${requestedPath}`);
    const normalizedBase = path.resolve(baseDir);
    const within = process.platform === 'win32'
      ? resolvedFile.toLowerCase().startsWith(`${normalizedBase.toLowerCase()}${path.sep}`)
      : resolvedFile.startsWith(`${normalizedBase}${path.sep}`);
    if (within && existsSync(resolvedFile) && statSync(resolvedFile).isFile()) {
      return net.fetch(pathToFileURL(resolvedFile).href);
    }
    return new Response(null, { status: 404 });
  });

  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  quitting = true;
  knowledgeCompanion?.stop();
  knowledgeCompanion = undefined;
  const activeBackend = backend;
  if (!activeBackend || shutdownCompleted) {
    return;
  }
  event.preventDefault();
  backend = undefined;
  void activeBackend.stop().finally(() => {
    shutdownCompleted = true;
    app.exit(0);
  });
});

function resetAccountScopedRenderer(): void {
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) {
    return;
  }
  resettingRenderer = true;
  try {
    for (const win of windows) {
      win.destroy();
    }
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    });
  } finally {
    resettingRenderer = false;
  }
}

async function createMainWindow(): Promise<void> {
  const renderer = new URL(rendererUrl);
  const win = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 680,
    minHeight: 560,
    title: 'SiYuan',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const wcId = win.webContents.id;
  allowedWindowWebContentsIds.add(wcId);
  win.on('closed', () => {
    allowedWindowWebContentsIds.delete(wcId);
  });

  chromeHost.bindWindow(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    const parsed = safeParseUrl(url);
    const backendOrigin = backend?.getOrigin();
    if (parsed && parsed.origin !== renderer.origin && (!backendOrigin || parsed.origin !== backendOrigin) && isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const parsed = safeParseUrl(url);
    if (
      !parsed
      || !isAllowedElectronRendererUrl(url, allowedRendererUrls)
      || isNimiSiyuanApiPath(parsed.pathname)
    ) {
      event.preventDefault();
      if (parsed && parsed.origin !== renderer.origin && isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
    }
  });

  win.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url === 'about:blank') {
      return;
    }
    const parsed = safeParseUrl(event.url);
    if (!parsed) {
      event.preventDefault();
      return;
    }
    const backendOrigin = backend?.getOrigin();
    const isEmbeddedSiyuan = Boolean(backendOrigin && parsed.origin === backendOrigin);
    if (!isEmbeddedSiyuan) {
      event.preventDefault();
      if (parsed.origin !== renderer.origin && isSafeExternalUrl(event.url)) {
        void shell.openExternal(event.url);
      }
    }
  });

  try {
    await win.loadURL(rendererUrl);
  } catch (error) {
    if (!win.isDestroyed()) {
      throw error;
    }
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) {
    return '';
  }
  if (values.length !== 1) {
    throw new Error('Nimi development renderer URL must be singular.');
  }
  const selected = values[0];
  if (!selected) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
