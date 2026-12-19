// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  mergeSiyuanCookieHeader,
  SiyuanBackend,
  validateReadOnlySelectSql,
} from '../../src-electron/backend.js';
import {
  SIYUAN_KNOWLEDGE_INTEGRATION_ID,
  SiyuanKnowledgeCompanion,
  type KnowledgeIntegrationClient,
} from '../../src-electron/knowledge-companion.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function pollUntil<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastValue: T | undefined;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      lastValue = await fn();
      if (predicate(lastValue)) {
        return lastValue;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (lastError) {
    throw lastError;
  }
  return lastValue as T;
}

describe('Real Upstream SiYuan Go + SQLite Kernel E2E', () => {
  const tempDirs: string[] = [];
  const activeBackends: SiyuanBackend[] = [];

  afterAll(async () => {
    while (activeBackends.length > 0) {
      const instance = activeBackends.pop();
      await instance?.stop().catch(() => undefined);
    }
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('boots real compiled siyuan-kernel, serves Web UI + authenticated WS, persists SQLite notebooks/docs across restart, and serves integration.provide with zero orphan processes', async () => {
    const tempUserData = await mkdtemp(path.join(os.tmpdir(), 'nimi-siyuan-e2e-'));
    tempDirs.push(tempUserData);

    // 1. Start real compiled SiYuan Go kernel against isolated temp workspace
    const backend1 = new SiyuanBackend({
      appRoot: REPO_ROOT,
      userDataDir: tempUserData,
      packaged: false,
      startupTimeoutMs: 45_000,
    });
    activeBackends.push(backend1);

    const info1 = await backend1.waitForReady();
    expect(info1.port).toBeGreaterThan(0);
    expect(info1.pid).toBeGreaterThan(0);
    expect(info1.version).toMatch(/^\d+\.\d+/u);
    expect(isPidAlive(info1.pid)).toBe(true);

    // 2. Verify /api/system/version rejects unauthenticated requests and succeeds when authenticated
    const unauthResp = await fetch(`${info1.origin}/api/notebook/lsNotebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: info1.origin },
      body: '{}',
    });
    expect(unauthResp.status).toBe(401);

    const version = await backend1.getVersion();
    expect(version).toBe(info1.version);

    // 3. Verify real built upstream SiYuan Desktop Web UI HTML is served cleanly
    const cookieHeader = mergeSiyuanCookieHeader(undefined, backend1.getSessionCookiePair() ?? '');
    const htmlResp = await fetch(info1.appUrl, {
      method: 'GET',
      headers: {
        Cookie: cookieHeader,
        'Sec-Fetch-Site': 'same-origin',
        'User-Agent': 'Mozilla/5.0 Chrome/134.0.0.0 Safari/537.36',
      },
      redirect: 'manual',
    });
    expect(htmlResp.status).toBe(200);
    const htmlBody = await htmlResp.text();
    expect(htmlBody).toContain('<title>SiYuan</title>');
    expect(htmlBody).toContain('id="layouts"');
    expect(htmlBody).toContain('/stage/build/desktop/');

    // 4. Verify real authenticated WebSocket /ws handshake works natively
    const wsUrl = `ws://${info1.host}/ws?app=nimi-e2e&id=nimi-session-1`;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, {
        headers: {
          Cookie: cookieHeader,
          Origin: info1.origin,
        },
      });
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error('WebSocket /ws handshake timed out.'));
      }, 10_000);
      ws.once('open', () => {
        clearTimeout(timer);
        ws.send(JSON.stringify({ cmd: 'ping', reqId: 1, param: {} }));
        setTimeout(() => {
          ws.close();
          resolve();
        }, 250);
      });
      ws.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // 5. Create real notebook & Markdown document via live SiYuan kernel APIs
    const notebook = await backend1.createNotebook('Nimi Verification Vault');
    expect(notebook.id).toMatch(/^[0-9]{14}-[0-9a-z]{7}$/u);
    expect(notebook.name).toBe('Nimi Verification Vault');

    const uniqueToken = `SIYUAN_PERSIST_${Date.now()}`;
    const docId = await backend1.createDocWithMd(
      notebook.id,
      '/Architecture/Real Kernel Proof',
      `# Real Kernel Proof\n\nVerified live Go + SQLite token: ${uniqueToken}\n`,
    );
    expect(docId).toMatch(/^[0-9]{14}-[0-9a-z]{7}$/u);

    // 6. Query back via real SQLite /api/query/sql
    const indexedRows = await pollUntil(
      () => backend1.querySql(`SELECT id, box, hpath, content, type FROM blocks WHERE content LIKE '%${uniqueToken}%'`),
      (rows) => rows.length > 0,
    );
    expect(indexedRows.some((row) => row.box === notebook.id && row.content.includes(uniqueToken))).toBe(true);

    // 7. Exercise integration.provide (io.github.nimiplatform.siyuan.knowledge.v1) against live kernel
    const mockIntegration = {
      registerProvider: async () => ({ targetRef: 'target-siyuan-1' }),
      pollProvider: async () => ({ calls: [], canceledCallIds: [] }),
      completeProvider: async () => undefined,
      unregisterProvider: async () => undefined,
    } as unknown as KnowledgeIntegrationClient;
    const companion = new SiyuanKnowledgeCompanion(mockIntegration, backend1);
    expect(SIYUAN_KNOWLEDGE_INTEGRATION_ID).toBe('io.github.nimiplatform.siyuan.knowledge.v1');

    const listed = await companion.executeOperation('knowledge.list_notebooks', '{}', new AbortController().signal);
    expect(listed.kernel_version).toBe(info1.version);
    expect(Array.isArray(listed.notebooks)).toBe(true);
    expect((listed.notebooks as Array<{ id: string }>).some((nb) => nb.id === notebook.id)).toBe(true);

    const searched = await companion.executeOperation(
      'knowledge.search_blocks',
      JSON.stringify({ query: uniqueToken, notebook_id: notebook.id, limit: 10 }),
      new AbortController().signal,
    );
    expect(searched.count).toBeGreaterThan(0);

    const companionMarker = `COMPANION_APPEND_${Date.now()}`;
    const appendedToDoc = await companion.executeOperation(
      'knowledge.append_note',
      JSON.stringify({
        parent_block_id: docId,
        markdown: `Appended via integration.provide: ${companionMarker}`,
      }),
      new AbortController().signal,
    );
    expect(appendedToDoc.mode).toBe('append_block');
    expect(appendedToDoc.parent_block_id).toBe(docId);

    const createdViaCompanion = await companion.executeOperation(
      'knowledge.append_note',
      JSON.stringify({
        notebook_id: notebook.id,
        title: 'Companion Created Doc',
        markdown: `# Companion Created Doc\n\nPersisted companion note ${companionMarker}`,
      }),
      new AbortController().signal,
    );
    expect(createdViaCompanion.mode).toBe('create_doc');
    expect(createdViaCompanion.notebook_id).toBe(notebook.id);
    expect(typeof createdViaCompanion.doc_id).toBe('string');

    // Confirm companion-written content is indexed in SQLite before stopping
    const companionRows = await pollUntil(
      () => backend1.searchBlocks({ query: companionMarker, notebookId: notebook.id }),
      (rows) => rows.length >= 2,
    );
    expect(companionRows.length).toBeGreaterThanOrEqual(2);

    // Reject invalid input fail-closed
    await expect(
      companion.executeOperation('knowledge.append_note', JSON.stringify({ unknown: 1 }), new AbortController().signal),
    ).rejects.toThrow('KNOWLEDGE_INVALID_INPUT');
    expect(() => validateReadOnlySelectSql('DELETE FROM blocks')).toThrow();

    // 8. Stop first siyuan-kernel cleanly and verify PID exits (zero orphan process)
    await backend1.stop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(isPidAlive(info1.pid)).toBe(false);

    // 9. Restart a brand-new siyuan-kernel process against the SAME workspace directory
    const backend2 = new SiyuanBackend({
      appRoot: REPO_ROOT,
      userDataDir: tempUserData,
      packaged: false,
      startupTimeoutMs: 45_000,
    });
    activeBackends.push(backend2);

    const info2 = await backend2.waitForReady();
    expect(info2.pid).toBeGreaterThan(0);
    expect(info2.pid).not.toBe(info1.pid);

    // Verify notebook, original doc, and companion-written note persisted on disk across restart
    const persistedNotebooks = await backend2.listNotebooks();
    expect(persistedNotebooks.some((nb) => nb.id === notebook.id && nb.name === 'Nimi Verification Vault')).toBe(true);

    const persistedOrig = await pollUntil(
      () => backend2.querySql(`SELECT id, box, content FROM blocks WHERE content LIKE '%${uniqueToken}%'`),
      (rows) => rows.length > 0,
    );
    expect(persistedOrig.some((row) => row.box === notebook.id)).toBe(true);

    const persistedCompanion = await pollUntil(
      () => backend2.querySql(`SELECT id, box, content FROM blocks WHERE content LIKE '%${companionMarker}%'`),
      (rows) => rows.length >= 2,
    );
    expect(persistedCompanion.length).toBeGreaterThanOrEqual(2);

    // 10. Final clean shutdown and verify 0 orphan processes remain
    await backend2.stop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(isPidAlive(info2.pid)).toBe(false);
  });
});
