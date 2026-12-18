import { useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, ZoomIn, ZoomOut } from 'lucide-react';
import { buildKnowledgeGraph } from '@/core/graph';
import type { UiCopy } from '@/core/i18n';
import type { AppLocale, SyWorkspace } from '@/core/types';

export interface KnowledgeGraphViewProps {
  readonly copy: UiCopy;
  readonly locale: AppLocale;
  readonly workspace: SyWorkspace;
  readonly activeDocId: string | null;
  readonly onOpenDocument: (docId: string) => void;
}

export function KnowledgeGraphView({
  copy,
  locale,
  workspace,
  activeDocId,
  onOpenDocument,
}: KnowledgeGraphViewProps) {
  const [notebookFilter, setNotebookFilter] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    activeDocId ?? workspace.documents[0]?.id ?? null,
  );
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  const graph = useMemo(
    () =>
      buildKnowledgeGraph(workspace, {
        notebookId: notebookFilter,
        width: 920,
        height: 560,
      }),
    [workspace, notebookFilter],
  );

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  const activeFocusId = hoveredNodeId ?? selectedNodeId;
  const selectedNode =
    (selectedNodeId ? nodeById.get(selectedNodeId) : null) ?? graph.nodes[0] ?? null;

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges.filter(
      (e) => e.sourceId === selectedNode.id || e.targetId === selectedNode.id,
    );
  }, [graph.edges, selectedNode]);

  const highlightedNeighborIds = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set<string>([activeFocusId]);
    for (const e of graph.edges) {
      if (e.sourceId === activeFocusId) set.add(e.targetId);
      if (e.targetId === activeFocusId) set.add(e.sourceId);
    }
    return set;
  }, [activeFocusId, graph.edges]);

  return (
    <div
      className="flex-1 min-h-0 flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--sy-bg)' }}
    >
      {/* Graph Toolbar */}
      <div
        className="px-5 py-3 border-b flex items-center justify-between gap-3 flex-wrap shrink-0"
        style={{
          backgroundColor: 'var(--sy-surface)',
          borderColor: 'var(--sy-border)',
        }}
      >
        <div>
          <h1 className="text-sm font-bold m-0">{copy.graphTitle}</h1>
          <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--sy-muted)' }}>
            {copy.graphSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Notebook Filter Pills */}
          <button
            type="button"
            onClick={() => setNotebookFilter(null)}
            className="px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer"
            style={{
              backgroundColor:
                notebookFilter === null ? 'var(--sy-accent-soft)' : 'var(--sy-surface-subtle)',
              borderColor: notebookFilter === null ? 'var(--sy-accent)' : 'var(--sy-border)',
              color: notebookFilter === null ? 'var(--sy-accent)' : 'var(--sy-text-secondary)',
            }}
          >
            {copy.allNotebooks} ({workspace.documents.length})
          </button>

          {workspace.notebooks.map((nb) => {
            const active = notebookFilter === nb.id;
            return (
              <button
                key={nb.id}
                type="button"
                onClick={() => setNotebookFilter(active ? null : nb.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--sy-surface)' : 'var(--sy-surface-subtle)',
                  borderColor: active ? nb.color : 'var(--sy-border)',
                  color: 'var(--sy-text)',
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: nb.color }}
                />
                <span>{locale === 'zh' ? nb.nameZh : nb.name}</span>
              </button>
            );
          })}

          <div
            className="flex items-center gap-1 pl-2 border-l"
            style={{ borderColor: 'var(--sy-border)' }}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
              className="p-1.5 rounded border cursor-pointer"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border)',
              }}
              aria-label="Zoom out graph"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.45, Math.round((z + 0.15) * 100) / 100))}
              className="p-1.5 rounded border cursor-pointer"
              style={{
                backgroundColor: 'var(--sy-surface-subtle)',
                borderColor: 'var(--sy-border)',
              }}
              aria-label="Zoom in graph"
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: SVG Canvas + Node Inspector */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-h-0 relative overflow-auto flex items-center justify-center p-4">
          <svg
            data-testid="sy-knowledge-graph-svg"
            viewBox={`0 0 ${graph.width} ${graph.height}`}
            className="w-full h-full max-w-5xl rounded-xl border"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
              transform: `scale(${zoom})`,
              transformOrigin: 'center center',
              transition: 'transform 160ms ease',
            }}
            role="img"
            aria-label={copy.graphTitle}
          >
            <defs>
              <marker
                id="sy-arrow-ref"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#d23f31" />
              </marker>
              <marker
                id="sy-arrow-wiki"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
              </marker>
            </defs>

            {/* Edges */}
            {graph.edges.map((edge) => {
              const source = nodeById.get(edge.sourceId);
              const target = nodeById.get(edge.targetId);
              if (!source || !target) return null;

              const dx = target.x - source.x;
              const dy = target.y - source.y;
              const dist = Math.sqrt(dx * dx + dy * dy) || 1;
              const ux = dx / dist;
              const uy = dy / dist;
              const startX = source.x + ux * (source.radius + 3);
              const startY = source.y + uy * (source.radius + 3);
              const endX = target.x - ux * (target.radius + 6);
              const endY = target.y - uy * (target.radius + 6);

              const isEmphasized =
                !activeFocusId ||
                edge.sourceId === activeFocusId ||
                edge.targetId === activeFocusId;
              const isBlockRef = edge.kind === 'block-ref';

              return (
                <line
                  key={edge.id}
                  data-edge-kind={edge.kind}
                  x1={startX}
                  y1={startY}
                  x2={endX}
                  y2={endY}
                  stroke={isBlockRef ? '#d23f31' : '#64748b'}
                  strokeWidth={isEmphasized ? Math.min(3, 1.3 + edge.weight * 0.5) : 1}
                  strokeDasharray={isBlockRef ? undefined : '5 4'}
                  strokeOpacity={isEmphasized ? 0.8 : 0.2}
                  markerEnd={isBlockRef ? 'url(#sy-arrow-ref)' : 'url(#sy-arrow-wiki)'}
                />
              );
            })}

            {/* Nodes */}
            {graph.nodes.map((node) => {
              const isSelected = selectedNode?.id === node.id;
              const isDimmed =
                highlightedNeighborIds !== null && !highlightedNeighborIds.has(node.id);

              return (
                <g
                  key={node.id}
                  data-graph-node={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={() => setSelectedNodeId(node.id)}
                  onDoubleClick={() => onOpenDocument(node.id)}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  className="cursor-pointer"
                  style={{ opacity: isDimmed ? 0.3 : 1, transition: 'opacity 140ms ease' }}
                >
                  {isSelected && (
                    <circle
                      r={node.radius + 6}
                      fill="none"
                      stroke={node.color}
                      strokeWidth={2}
                      strokeOpacity={0.55}
                    />
                  )}
                  <circle
                    r={node.radius}
                    fill={node.color}
                    fillOpacity={0.92}
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={12}
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {node.icon}
                  </text>
                  <text
                    y={node.radius + 15}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={isSelected ? 700 : 500}
                    fill="currentColor"
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {node.shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Floating Legend */}
          <div
            className="absolute bottom-7 left-7 flex items-center gap-3 px-3 py-1.5 rounded-full border text-[11px]"
            style={{
              backgroundColor: 'var(--sy-surface)',
              borderColor: 'var(--sy-border)',
              color: 'var(--sy-text-secondary)',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 inline-block" style={{ backgroundColor: '#d23f31' }} />
              <span>
                {copy.blockRefLegend} ({graph.totalBlockRefs})
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-4 border-t-2 border-dashed inline-block"
                style={{ borderColor: '#64748b' }}
              />
              <span>
                {copy.wikiLinkLegend} ({graph.totalWikiLinks})
              </span>
            </span>
          </div>
        </div>

        {/* Selected Node Details Panel */}
        <aside
          className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l p-4 overflow-y-auto shrink-0 space-y-4"
          style={{
            backgroundColor: 'var(--sy-surface)',
            borderColor: 'var(--sy-border)',
          }}
        >
          {selectedNode ? (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: selectedNode.color }}
                  />
                  <span style={{ color: 'var(--sy-muted)' }}>{selectedNode.notebookName}</span>
                </div>
                <h2 className="text-sm font-bold m-0 leading-snug">
                  {selectedNode.icon} {selectedNode.title}
                </h2>
                <div className="flex items-center gap-2 pt-1 text-xs" style={{ color: 'var(--sy-muted)' }}>
                  <span>
                    {selectedNode.blockCount} {copy.blocksUnit}
                  </span>
                  <span>·</span>
                  <span>
                    {locale === 'zh' ? '入链' : 'In'} {selectedNode.incomingCount}
                  </span>
                  <span>·</span>
                  <span>
                    {locale === 'zh' ? '出链' : 'Out'} {selectedNode.outgoingCount}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenDocument(selectedNode.id)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--sy-accent)' }}
              >
                <ExternalLink size={13} />
                <span>{copy.openInEditor}</span>
              </button>

              <div className="space-y-2">
                <div className="text-xs font-semibold" style={{ color: 'var(--sy-muted)' }}>
                  {locale === 'zh'
                    ? `关联边 (${connectedEdges.length})`
                    : `Connected Links (${connectedEdges.length})`}
                </div>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--sy-muted)' }}>
                    {locale === 'zh' ? '暂无图谱连接' : 'No graph connections yet.'}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {connectedEdges.map((edge) => {
                      const isOutgoing = edge.sourceId === selectedNode.id;
                      const other = nodeById.get(isOutgoing ? edge.targetId : edge.sourceId);
                      if (!other) return null;
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => setSelectedNodeId(other.id)}
                          className="w-full text-left px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--sy-surface-subtle)',
                            borderColor: 'var(--sy-border)',
                          }}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: other.color }}
                            />
                            <span className="truncate font-medium">{other.shortLabel}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-mono">
                            <ArrowRight
                              size={11}
                              className={isOutgoing ? '' : 'rotate-180'}
                              style={{
                                color:
                                  edge.kind === 'block-ref' ? '#d23f31' : 'var(--sy-muted)',
                              }}
                            />
                            <span>{edge.kind === 'block-ref' ? '(())' : '[[]]'}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs" style={{ color: 'var(--sy-muted)' }}>
              {locale === 'zh' ? '暂无文档节点' : 'No document nodes in this view.'}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
