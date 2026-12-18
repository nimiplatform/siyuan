import {
  buildBlockIndex,
  extractBlockReferences,
  extractWikiLinks,
  resolveBlockReference,
  resolveWikiLink,
} from './blocks';
import type { SyWorkspace } from './types';

export interface KnowledgeGraphNode {
  readonly id: string;
  readonly title: string;
  readonly shortLabel: string;
  readonly icon: string;
  readonly notebookId: string;
  readonly notebookName: string;
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly blockCount: number;
  readonly incomingCount: number;
  readonly outgoingCount: number;
  readonly degree: number;
}

export interface KnowledgeGraphEdge {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly kind: 'block-ref' | 'wiki-link';
  readonly weight: number;
  readonly sampleAnchor: string;
}

export interface KnowledgeGraphData {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly KnowledgeGraphNode[];
  readonly edges: readonly KnowledgeGraphEdge[];
  readonly totalBlockRefs: number;
  readonly totalWikiLinks: number;
}

function truncateLabel(title: string, maxLen = 18): string {
  const clean = title.split('·')[0]?.trim() || title.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/**
 * Builds a deterministic, clustered interactive Knowledge Graph from all
 * `((block-id))` references and `[[Wiki Links]]` across the workspace.
 */
export function buildKnowledgeGraph(
  workspace: SyWorkspace,
  options: {
    readonly notebookId?: string | null;
    readonly width?: number;
    readonly height?: number;
  } = {},
): KnowledgeGraphData {
  const width = options.width ?? 920;
  const height = options.height ?? 560;
  const index = buildBlockIndex(workspace);

  const docs = options.notebookId
    ? workspace.documents.filter((d) => d.notebookId === options.notebookId)
    : [...workspace.documents];

  const visibleDocIds = new Set(docs.map((d) => d.id));
  const edgeMap = new Map<
    string,
    {
      sourceId: string;
      targetId: string;
      kind: 'block-ref' | 'wiki-link';
      weight: number;
      sampleAnchor: string;
    }
  >();

  let totalBlockRefs = 0;
  let totalWikiLinks = 0;

  for (const doc of docs) {
    for (const block of doc.blocks) {
      for (const ref of extractBlockReferences(block.content)) {
        const resolved = resolveBlockReference(index, ref.blockId);
        if (!resolved || resolved.docId === doc.id || !visibleDocIds.has(resolved.docId)) continue;
        totalBlockRefs += 1;
        const key = `${doc.id}-->${resolved.docId}::block-ref`;
        const existing = edgeMap.get(key);
        if (existing) {
          existing.weight += 1;
        } else {
          edgeMap.set(key, {
            sourceId: doc.id,
            targetId: resolved.docId,
            kind: 'block-ref',
            weight: 1,
            sampleAnchor: ref.anchor,
          });
        }
      }

      for (const link of extractWikiLinks(block.content)) {
        const resolved = resolveWikiLink(index, link.targetTitle);
        if (!resolved || resolved.docId === doc.id || !visibleDocIds.has(resolved.docId)) continue;
        totalWikiLinks += 1;
        const key = `${doc.id}-->${resolved.docId}::wiki-link`;
        const existing = edgeMap.get(key);
        if (existing) {
          existing.weight += 1;
        } else {
          edgeMap.set(key, {
            sourceId: doc.id,
            targetId: resolved.docId,
            kind: 'wiki-link',
            weight: 1,
            sampleAnchor: link.alias,
          });
        }
      }
    }
  }

  const edges: KnowledgeGraphEdge[] = [...edgeMap.entries()].map(([id, value]) => ({
    id,
    ...value,
  }));

  const incomingCounts = new Map<string, number>();
  const outgoingCounts = new Map<string, number>();
  for (const edge of edges) {
    outgoingCounts.set(edge.sourceId, (outgoingCounts.get(edge.sourceId) ?? 0) + edge.weight);
    incomingCounts.set(edge.targetId, (incomingCounts.get(edge.targetId) ?? 0) + edge.weight);
  }

  // Deterministic notebook-sector initial placement + spring relaxation
  const notebookOrder = workspace.notebooks.map((nb) => nb.id);
  const groups = new Map<string, typeof docs>();
  for (const doc of docs) {
    const arr = groups.get(doc.notebookId) ?? [];
    arr.push(doc);
    groups.set(doc.notebookId, arr);
  }

  const cx = width / 2;
  const cy = height / 2;
  const activeNotebooks = notebookOrder.filter((id) => (groups.get(id)?.length ?? 0) > 0);
  const sectorCount = Math.max(1, activeNotebooks.length);

  interface MutablePos {
    id: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
  }

  const posMap = new Map<string, MutablePos>();

  activeNotebooks.forEach((nbId, nbIdx) => {
    const list = groups.get(nbId) ?? [];
    const sectorAngle = (nbIdx / sectorCount) * Math.PI * 2 - Math.PI / 2;
    const clusterDist = sectorCount === 1 ? 0 : Math.min(width, height) * 0.23;
    const clusterX = cx + Math.cos(sectorAngle) * clusterDist;
    const clusterY = cy + Math.sin(sectorAngle) * clusterDist;

    list.forEach((doc, idx) => {
      const localAngle =
        sectorAngle + ((idx + 0.5) / Math.max(1, list.length)) * Math.PI * 2;
      const localRadius =
        list.length === 1
          ? 0
          : Math.min(width, height) * (sectorCount === 1 ? 0.31 : 0.17) + (idx % 2) * 26;
      posMap.set(doc.id, {
        id: doc.id,
        x: clusterX + Math.cos(localAngle) * localRadius,
        y: clusterY + Math.sin(localAngle) * localRadius,
        vx: 0,
        vy: 0,
      });
    });
  });

  const positions = [...posMap.values()];
  const iterations = 48;
  const padX = 76;
  const padY = 58;

  for (let step = 0; step < iterations; step += 1) {
    // Repulsion between every pair
    for (let i = 0; i < positions.length; i += 1) {
      for (let j = i + 1; j < positions.length; j += 1) {
        const a = positions[i]!;
        const b = positions[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 1;
        const dist = Math.sqrt(distSq);
        const minDist = 118;
        if (dist < minDist * 2.2) {
          const force = (minDist * minDist) / distSq * 0.14;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
    }

    // Gentle attraction along edges
    for (const edge of edges) {
      const a = posMap.get(edge.sourceId);
      const b = posMap.get(edge.targetId);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetDist = 155;
      const pull = (dist - targetDist) * 0.015;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    // Gentle centering & clamping
    for (const p of positions) {
      p.vx += (cx - p.x) * 0.004;
      p.vy += (cy - p.y) * 0.004;
      p.x = Math.max(padX, Math.min(width - padX, p.x + p.vx));
      p.y = Math.max(padY, Math.min(height - padY, p.y + p.vy));
      p.vx *= 0.65;
      p.vy *= 0.65;
    }
  }

  const nodes: KnowledgeGraphNode[] = docs.map((doc) => {
    const nb = index.notebookById.get(doc.notebookId);
    const pos = posMap.get(doc.id) ?? { x: cx, y: cy };
    const incomingCount = incomingCounts.get(doc.id) ?? 0;
    const outgoingCount = outgoingCounts.get(doc.id) ?? 0;
    const degree = incomingCount + outgoingCount;
    return {
      id: doc.id,
      title: doc.title,
      shortLabel: truncateLabel(doc.title),
      icon: doc.icon,
      notebookId: doc.notebookId,
      notebookName: nb?.nameZh ?? nb?.name ?? '',
      color: nb?.color ?? '#d23f31',
      x: Math.round(pos.x * 10) / 10,
      y: Math.round(pos.y * 10) / 10,
      radius: Math.min(27, 14 + degree * 1.8),
      blockCount: doc.blocks.length,
      incomingCount,
      outgoingCount,
      degree,
    };
  });

  return {
    width,
    height,
    nodes,
    edges,
    totalBlockRefs,
    totalWikiLinks,
  };
}
