import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import { ExternalLink, GitBranch, Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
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

  const selectedTask = allTasks.find((tk) => tk.id === selectedTaskId) ?? null;

  const { nodes, edges } = useMemo(() => {
    const childrenByParent = new Map<string, TaskSummary[]>();
    const roots: TaskSummary[] = [];

    for (const tk of allTasks) {
      if (tk.parentTaskId && allTasks.some((p) => p.id === tk.parentTaskId)) {
        const arr = childrenByParent.get(tk.parentTaskId) ?? [];
        arr.push(tk);
        childrenByParent.set(tk.parentTaskId, arr);
      } else {
        roots.push(tk);
      }
    }

    const builtNodes: Node[] = [];
    const builtEdges: Edge[] = [];
    let leafRow = 0;

    const layoutBranch = (task: TaskSummary, depth: number, parentNodeId: string): number => {
      const children = childrenByParent.get(task.id) ?? [];
      let y: number;
      if (children.length === 0) {
        y = leafRow * 84;
        leafRow += 1;
      } else {
        const childYs = children.map((child) => layoutBranch(child, depth + 1, task.id));
        y = (childYs[0]! + childYs[childYs.length - 1]!) / 2;
      }

      const stColor = statuses.find((s) => s.id === task.statusId)?.color ?? "#6366F1";
      const isSelected = task.id === selectedTaskId;

      builtNodes.push({
        id: task.id,
        position: { x: depth * 280, y },
        data: { label: task.title },
        style: {
          borderRadius: 12,
          border: isSelected ? `2px solid #4F46E5` : `1.5px solid ${stColor}`,
          background: "var(--bg-elevated)",
          color: "var(--text-primary)",
          padding: "8px 14px",
          fontSize: 12,
          fontWeight: 600,
          boxShadow: isSelected ? "0 0 0 3px rgba(99, 102, 241, 0.25)" : undefined,
          minWidth: 160,
        },
      });

      builtEdges.push({
        id: `e-${parentNodeId}-${task.id}`,
        source: parentNodeId,
        target: task.id,
        type: "smoothstep",
        style: { stroke: stColor, strokeWidth: 1.75 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stColor },
      });

      return y;
    };

    const rootYs = roots.map((r) => layoutBranch(r, 1, "project-root"));
    const rootY =
      rootYs.length > 0 ? (rootYs[0]! + rootYs[rootYs.length - 1]!) / 2 : 0;

    builtNodes.unshift({
      id: "project-root",
      position: { x: 0, y: rootY },
      data: { label: project.name },
      style: {
        borderRadius: 14,
        border: `2px solid ${project.color}`,
        background: project.color,
        color: "#FFFFFF",
        padding: "10px 18px",
        fontSize: 13,
        fontWeight: 700,
        minWidth: 180,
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

  return (
    <div className="flex flex-col gap-3">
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
      </div>

      <div className="h-[520px] w-full overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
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
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}
