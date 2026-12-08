import "@xyflow/react/dist/style.css";
import {
  Background,
  ControlButton,
  Controls,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  ExternalLink,
  Focus,
  GitBranch,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Unlock,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Project, ProjectStatus, TaskSummary } from "@core/ipc/client";
import { Button, Input } from "@shared/index";

interface MindMapViewProps {
  project: Project;
  allTasks: TaskSummary[];
  statuses: ProjectStatus[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onCreateTask: (title: string, parentTaskId: string | null) => void;
  onReparentTask: (taskId: string, newParentId: string | null) => void;
}

const COLUMN_X_STEP = 340;
const LEAF_Y_STEP = 96;
const ROOT_BRANCH_EXTRA_GAP = 42;

/**
 * Estime la hauteur verticale nécessaire pour un nœud afin d'éviter tout chevauchement
 * sur les titres longs (2-3 lignes).
 */
function estimateNodeSlotHeight(title: string): number {
  const lines = Math.max(1, Math.ceil(title.length / 26));
  return Math.max(LEAF_Y_STEP, 54 + lines * 20);
}

export function MindMapView({
  project,
  allTasks,
  statuses,
  canWrite,
  onSelectTask,
  onCreateTask,
  onReparentTask,
}: MindMapViewProps) {
  const { t } = useTranslation();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [quickConnectParentId, setQuickConnectParentId] = useState<string | null | undefined>(
    undefined,
  );
  const [quickConnectTitle, setQuickConnectTitle] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isInteractive, setIsInteractive] = useState(true);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);

  const selectedTask = allTasks.find((tk) => tk.id === selectedTaskId) ?? null;
  const quickConnectParent =
    quickConnectParentId && quickConnectParentId !== "project-root"
      ? (allTasks.find((tk) => tk.id === quickConnectParentId) ?? null)
      : null;

  // Sortir du plein écran avec la touche Échap (Esc)
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  // Recadrer automatiquement la carte lors du passage plein écran / normal
  useEffect(() => {
    if (!rfInstance) return;
    const timer = window.setTimeout(() => {
      void rfInstance.fitView({ padding: 0.16, duration: 220 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isFullscreen, rfInstance, allTasks.length]);

  const { nodes, edges } = useMemo(() => {
    const childrenByParent = new Map<string, TaskSummary[]>();
    const roots: TaskSummary[] = [];
    const taskIdSet = new Set(allTasks.map((tk) => tk.id));

    for (const tk of allTasks) {
      if (tk.parentTaskId && taskIdSet.has(tk.parentTaskId)) {
        const arr = childrenByParent.get(tk.parentTaskId) ?? [];
        arr.push(tk);
        childrenByParent.set(tk.parentTaskId, arr);
      } else {
        roots.push(tk);
      }
    }

    roots.sort((a, b) => a.position - b.position);
    for (const [, list] of childrenByParent) {
      list.sort((a, b) => a.position - b.position);
    }

    const builtNodes: Node[] = [];
    const builtEdges: Edge[] = [];
    let currentY = 0;

    const layoutBranch = (task: TaskSummary, depth: number, parentNodeId: string): number => {
      const children = childrenByParent.get(task.id) ?? [];
      let y: number;

      if (children.length === 0) {
        const slot = estimateNodeSlotHeight(task.title);
        y = currentY;
        currentY += slot;
      } else {
        const childYs = children.map((child) => layoutBranch(child, depth + 1, task.id));
        y = (childYs[0]! + childYs[childYs.length - 1]!) / 2;
      }

      const status = statuses.find((s) => s.id === task.statusId);
      const stColor = status?.color ?? "#6366F1";
      const isSelected = task.id === selectedTaskId;

      builtNodes.push({
        id: task.id,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        position: { x: depth * COLUMN_X_STEP, y },
        data: { label: task.title },
        style: {
          width: 230,
          borderRadius: 12,
          border: isSelected ? "2px solid #4F46E5" : `1.5px solid ${stColor}`,
          borderLeft: `5px solid ${stColor}`,
          background: "var(--bg-elevated)",
          color: "var(--text-primary)",
          padding: "10px 14px",
          fontSize: 12,
          fontWeight: depth === 1 ? 600 : 500,
          lineHeight: 1.35,
          textAlign: "left",
          whiteSpace: "normal",
          wordBreak: "break-word",
          boxShadow: isSelected
            ? "0 0 0 3px rgba(99, 102, 241, 0.28)"
            : "0 1px 3px rgba(15, 23, 42, 0.08)",
        },
      });

      builtEdges.push({
        id: `e-${parentNodeId}-${task.id}`,
        source: parentNodeId,
        target: task.id,
        type: "default",
        style: {
          stroke: stColor,
          strokeWidth: depth === 1 ? 2.25 : 1.75,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stColor,
          width: 16,
          height: 16,
        },
      });

      return y;
    };

    const rootYs: number[] = [];
    roots.forEach((r, idx) => {
      if (idx > 0) {
        currentY += ROOT_BRANCH_EXTRA_GAP;
      }
      rootYs.push(layoutBranch(r, 1, "project-root"));
    });

    const rootY =
      rootYs.length > 0 ? (rootYs[0]! + rootYs[rootYs.length - 1]!) / 2 : 0;

    builtNodes.unshift({
      id: "project-root",
      type: "input",
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      position: { x: 0, y: rootY },
      data: { label: project.name },
      style: {
        width: 220,
        borderRadius: 14,
        border: `2px solid ${project.color}`,
        background: project.color,
        color: "#FFFFFF",
        padding: "12px 18px",
        fontSize: 13,
        fontWeight: 700,
        lineHeight: 1.35,
        textAlign: "center",
        whiteSpace: "normal",
        wordBreak: "break-word",
        boxShadow: "0 4px 12px rgba(15, 23, 42, 0.14)",
      },
    });

    return { nodes: builtNodes, edges: builtEdges };
  }, [allTasks, statuses, project, selectedTaskId]);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!newNodeTitle.trim()) return;
    onCreateTask(newNodeTitle.trim(), selectedTaskId);
    setNewNodeTitle("");
  };

  const handleConnect = (connection: Connection) => {
    if (!canWrite || !connection.source || !connection.target) return;
    if (connection.target === "project-root" || connection.source === connection.target) return;
    const newParentId = connection.source === "project-root" ? null : connection.source;
    onReparentTask(connection.target, newParentId);
  };

  const handleConnectEnd = (
    _event: MouseEvent | TouchEvent,
    connectionState: FinalConnectionState,
  ) => {
    if (!canWrite || connectionState.isValid) return;
    const fromId = connectionState.fromNode?.id;
    if (!fromId) return;
    setQuickConnectParentId(fromId);
    setQuickConnectTitle("");
    setSelectedTaskId(fromId === "project-root" ? null : fromId);
  };

  const handleQuickConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (quickConnectParentId === undefined) return;
    const title = quickConnectTitle.trim() || t("tasks.newTask");
    onCreateTask(
      title,
      quickConnectParentId === "project-root" ? null : quickConnectParentId,
    );
    setQuickConnectParentId(undefined);
    setQuickConnectTitle("");
  };

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-3 bg-bg-primary p-4"
          : "flex flex-col gap-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated p-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {canWrite ? (
            <form onSubmit={handleCreate} className="flex flex-1 flex-wrap items-center gap-2">
              <Input
                value={newNodeTitle}
                onChange={(e) => setNewNodeTitle(e.target.value)}
                placeholder={
                  selectedTask
                    ? t("mindmap.addChildTo", { title: selectedTask.title })
                    : t("mindmap.addRootTask")
                }
                className="h-8 min-w-56 flex-1 text-xs"
              />
              <Button size="sm" type="submit" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                {selectedTask ? t("tasks.subtasks") : t("tasks.newTask")}
              </Button>
            </form>
          ) : (
            <p className="text-xs text-text-secondary">{t("mindmap.hint")}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedTask ? (
            <div className="flex flex-wrap items-center gap-2 border-l border-border-default pl-3">
              {canWrite ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <GitBranch className="h-3.5 w-3.5 text-text-muted" />
                  <select
                    aria-label={t("mindmap.reparentLabel")}
                    value={selectedTask.parentTaskId ?? ""}
                    onChange={(e) =>
                      onReparentTask(selectedTask.id, e.target.value || null)
                    }
                    className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
                  >
                    <option value="">{t("mindmap.rootNode")}</option>
                    {allTasks
                      .filter((other) => other.id !== selectedTask.id)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.title}
                        </option>
                      ))}
                  </select>
                </div>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onSelectTask(selectedTask.id)}
                leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
              >
                {t("mindmap.openDetail")}
              </Button>
            </div>
          ) : null}

          <Button
            size="sm"
            variant="ghost"
            onClick={() => void rfInstance?.fitView({ padding: 0.16, duration: 220 })}
            title={t("mindmap.fitView")}
            leftIcon={<Focus className="h-3.5 w-3.5" />}
          >
            {t("mindmap.fitView")}
          </Button>

          {isFullscreen ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setIsFullscreen(false)}
              aria-label={t("mindmap.exitFullscreen")}
              title={`${t("mindmap.exitFullscreen")} (Esc)`}
              leftIcon={<X className="h-3.5 w-3.5" />}
            >
              {t("common.close")}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        className={`relative w-full overflow-hidden rounded-xl border border-border-default bg-bg-elevated ${
          isFullscreen ? "flex-1" : "h-[calc(100vh-240px)] min-h-[620px]"
        }`}
      >
        {isFullscreen ? (
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            aria-label={t("mindmap.exitFullscreen")}
            title={`${t("mindmap.exitFullscreen")} (Esc)`}
            className="absolute right-3 top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-elevated/95 text-text-secondary shadow-sm transition-colors hover:border-brand-500/50 hover:text-text-primary cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}

        {quickConnectParentId !== undefined ? (
          <form
            onSubmit={handleQuickConnectSubmit}
            className="absolute left-1/2 top-3 z-20 flex w-full max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border border-brand-500/60 bg-bg-elevated/95 p-2.5 shadow-xl backdrop-blur-sm"
          >
            <Input
              autoFocus
              value={quickConnectTitle}
              onChange={(e) => setQuickConnectTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setQuickConnectParentId(undefined);
                }
              }}
              placeholder={
                quickConnectParent
                  ? t("mindmap.addChildTo", { title: quickConnectParent.title })
                  : t("mindmap.addRootTask")
              }
              className="h-8 flex-1 text-xs"
            />
            <Button size="sm" type="submit" leftIcon={<Plus className="h-3.5 w-3.5" />}>
              {t("common.create")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setQuickConnectParentId(undefined)}
              aria-label={t("common.cancel")}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </form>
        ) : null}

        <ReactFlow
          nodes={nodes}
          edges={edges}
          onInit={setRfInstance}
          fitView
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.2}
          maxZoom={2}
          panOnDrag={isInteractive}
          nodesDraggable={isInteractive}
          nodesConnectable={canWrite && isInteractive}
          elementsSelectable={isInteractive}
          onConnect={handleConnect}
          onConnectEnd={handleConnectEnd}
          onNodeClick={(_, node) => {
            if (node.id === "project-root") {
              setSelectedTaskId(null);
            } else {
              setSelectedTaskId(node.id);
            }
          }}
          onNodeDoubleClick={(_, node) => {
            if (node.id !== "project-root") {
              onSelectTask(node.id);
            }
          }}
        >
          <Background gap={18} size={1} />
          <MiniMap pannable zoomable />
          <Controls showZoom={false} showFitView={false} showInteractive={false}>
            <ControlButton
              onClick={() => void rfInstance?.zoomIn({ duration: 150 })}
              title={t("mindmap.zoomIn")}
              aria-label={t("mindmap.zoomIn")}
            >
              <Plus className="h-3.5 w-3.5" />
            </ControlButton>
            <ControlButton
              onClick={() => void rfInstance?.zoomOut({ duration: 150 })}
              title={t("mindmap.zoomOut")}
              aria-label={t("mindmap.zoomOut")}
            >
              <Minus className="h-3.5 w-3.5" />
            </ControlButton>
            <ControlButton
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? t("mindmap.exitFullscreen") : t("mindmap.fullscreen")}
              aria-label={isFullscreen ? t("mindmap.exitFullscreen") : t("mindmap.fullscreen")}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </ControlButton>
            <ControlButton
              onClick={() => setIsInteractive((v) => !v)}
              title={isInteractive ? t("mindmap.lockView") : t("mindmap.unlockView")}
              aria-label={isInteractive ? t("mindmap.lockView") : t("mindmap.unlockView")}
            >
              {isInteractive ? (
                <Unlock className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
            </ControlButton>
          </Controls>
        </ReactFlow>
      </div>
    </div>
  );
}
