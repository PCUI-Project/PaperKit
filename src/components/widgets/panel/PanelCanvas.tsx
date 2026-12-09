"use client";

import { useState, useCallback, type ReactNode } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type OnConnect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { PlusIcon } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { updateCommittedWidget } from "@/app/actions/commitWidget";
import type { PanelCanvasConfig, WidgetSpec } from "@/schemas/widget";

interface PanelCanvasProps {
  config: PanelCanvasConfig;
  spec?: WidgetSpec;
  committed?: boolean;
  headerActions?: ReactNode;
}

export function PanelCanvas({
  config,
  spec,
  committed = false,
  headerActions,
}: PanelCanvasProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-sm font-semibold text-foreground/75 truncate flex-1 min-w-0">
          {config.title}
        </span>
        {headerActions && (
          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
          </div>
        )}
        <span className="text-muted-foreground/50 text-[10px] shrink-0">
          {collapsed ? "▸" : "▾"}
        </span>
      </div>

      {!collapsed && (
        <div style={{ height: 280 }} className="relative">
          <ReactFlowProvider>
            <CanvasFlow config={config} spec={spec} committed={committed} />
          </ReactFlowProvider>
        </div>
      )}
    </div>
  );
}

function CanvasFlow({
  config,
  spec,
  committed,
}: {
  config: PanelCanvasConfig;
  spec?: WidgetSpec;
  committed: boolean;
}) {
  const updateWidget = useWorkspaceStore((s) => s.updateWidget);

  const initialNodes: Node[] = config.nodes.map((n) => ({
    id: n.id,
    position: { x: n.x, y: n.y },
    data: { label: n.label },
    style: n.color
      ? {
          background: n.color,
          color: "#fff",
          borderRadius: 6,
          fontSize: 11,
          padding: "4px 8px",
          border: "none",
        }
      : { borderRadius: 6, fontSize: 11, padding: "4px 8px" },
  }));

  const initialEdges: Edge[] = config.edges.map((e, i) => ({
    id: `e-${i}`,
    source: e.source,
    target: e.target,
    label: e.label,
    type: "smoothstep",
    style: { strokeWidth: 1.5 },
  }));

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [newNodeLabel, setNewNodeLabel] = useState("");
  const [showAdd, setShowAdd] = useState(false);

  const persistCanvas = useCallback(
    async (nextNodes: Node[], nextEdges: Edge[]) => {
      if (!committed || !spec) return;
      const nextConfig: PanelCanvasConfig = {
        ...config,
        nodes: nextNodes.map((n) => ({
          id: n.id,
          label: String(n.data?.label ?? n.id),
          x: Math.round(n.position.x),
          y: Math.round(n.position.y),
          color:
            typeof n.style?.background === "string"
              ? n.style.background
              : undefined,
        })),
        edges: nextEdges.map((e) => ({
          source: e.source,
          target: e.target,
          label: typeof e.label === "string" ? e.label : undefined,
        })),
      };
      const updatedSpec: WidgetSpec = {
        ...spec,
        components: spec.components.map((entry) =>
          entry.config.type === "panel-canvas" &&
          entry.config.title === config.title
            ? { ...entry, config: nextConfig }
            : entry
        ),
      };
      updateWidget(updatedSpec);
      try {
        await updateCommittedWidget(updatedSpec);
      } catch (err) {
        console.error("[PanelCanvas] Failed to persist canvas edits:", err);
      }
    },
    [committed, spec, config, updateWidget]
  );

  const onConnect: OnConnect = useCallback(
    (connection) => {
      setEdges((eds) => {
        const next = addEdge(connection, eds);
        void persistCanvas(nodes, next);
        return next;
      });
    },
    [setEdges, nodes, persistCanvas]
  );

  const handleNodeDragStop = useCallback(
    (_event: React.MouseEvent, draggedNode: Node) => {
      const nextNodes = nodes.map((n) =>
        n.id === draggedNode.id ? { ...n, position: draggedNode.position } : n
      );
      void persistCanvas(nextNodes, edges);
    },
    [nodes, edges, persistCanvas]
  );

  function handleAddNode() {
    if (!newNodeLabel.trim()) return;
    const id = `node-${Date.now()}`;
    const nextNode: Node = {
      id,
      position: { x: 40 + (nodes.length % 3) * 100, y: 40 + nodes.length * 30 },
      data: { label: newNodeLabel.trim() },
      style: {
        background: "#4f46e5",
        color: "#fff",
        borderRadius: 6,
        fontSize: 11,
        padding: "4px 8px",
        border: "none",
      },
    };
    const nextNodes = [...nodes, nextNode];
    setNodes(nextNodes);
    void persistCanvas(nextNodes, edges);
    setNewNodeLabel("");
    setShowAdd(false);
  }

  return (
    <>
      {config.editable && (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
          {showAdd ? (
            <div className="flex items-center gap-1 bg-popover border border-border rounded shadow-sm px-1.5 py-0.5">
              <input
                autoFocus
                value={newNodeLabel}
                onChange={(e) => setNewNodeLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddNode();
                  if (e.key === "Escape") setShowAdd(false);
                }}
                placeholder="Concept label…"
                className="w-24 text-[10px] bg-transparent outline-none"
              />
              <button
                type="button"
                onClick={handleAddNode}
                className="text-[10px] font-medium text-blue-600 hover:underline"
              >
                Add
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="flex items-center gap-0.5 rounded bg-background/90 border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground shadow-xs"
            >
              <PlusIcon size={10} />
              <span>Node</span>
            </button>
          )}
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={config.editable ? onNodesChange : undefined}
        onEdgesChange={config.editable ? onEdgesChange : undefined}
        onConnect={config.editable ? onConnect : undefined}
        onNodeDragStop={config.editable ? handleNodeDragStop : undefined}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesDraggable={config.editable}
        nodesConnectable={config.editable}
        elementsSelectable={true}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          gap={16}
          size={1}
          color="hsl(var(--muted-foreground) / 0.2)"
        />
        <Controls
          showInteractive={false}
          style={{ transform: "scale(0.8)", transformOrigin: "bottom left" }}
        />
        <MiniMap
          nodeStrokeWidth={2}
          style={{ height: 55, width: 75 }}
          zoomable
          pannable
        />
      </ReactFlow>
    </>
  );
}
