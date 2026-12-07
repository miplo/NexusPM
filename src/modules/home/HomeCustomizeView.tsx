import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  Bell,
  Briefcase,
  CalendarClock,
  Check,
  Columns2,
  Flame,
  GripVertical,
  LayoutGrid,
  Maximize2,
  Megaphone,
  PieChart,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@shared/index";
import {
  HOME_WIDGET_CATALOG,
  loadHomeLayout,
  resetHomeLayout,
  saveHomeLayout,
  type HomeWidgetId,
  type HomeWidgetLayoutItem,
} from "./homeWidgetsConfig";

function getWidgetIcon(id: HomeWidgetId) {
  switch (id) {
    case "announcements":
      return Megaphone;
    case "active_projects":
      return Briefcase;
    case "status_overview":
      return PieChart;
    case "team_workload":
      return Users;
    case "upcoming_deadlines":
      return CalendarClock;
    case "my_priority_tasks":
      return Flame;
    case "recent_notifications":
      return Bell;
  }
}

function SortableWidgetRow({
  item,
  onToggleSpan,
  onRemove,
}: {
  item: HomeWidgetLayoutItem;
  onToggleSpan: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const def = HOME_WIDGET_CATALOG.find((w) => w.id === item.id)!;
  const Icon = getWidgetIcon(item.id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-primary p-3.5 transition-shadow ${
        isDragging ? "z-20 border-brand-500 shadow-lg opacity-90" : ""
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("home.customize.dragHandle")}
          className="cursor-grab rounded-md p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${def.accentClass}`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-text-primary">{t(def.titleKey)}</p>
          <p className="truncate text-xs text-text-muted">{t(def.descriptionKey)}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          onClick={onToggleSpan}
          title={
            item.span === "full"
              ? t("home.customize.switchHalf")
              : t("home.customize.switchFull")
          }
          leftIcon={
            item.span === "full" ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <Columns2 className="h-3.5 w-3.5" />
            )
          }
        >
          {item.span === "full" ? t("home.customize.spanFull") : t("home.customize.spanHalf")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onRemove}
          aria-label={t("common.delete")}
        >
          <Trash2 className="h-3.5 w-3.5 text-status-danger" />
        </Button>
      </div>
    </div>
  );
}

export function HomeCustomizeView({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const goHome = useWorkspaceNavStore((s) => s.goHome);
  const [items, setItems] = useState<HomeWidgetLayoutItem[]>(() => loadHomeLayout(userId));

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
  );

  const persist = (next: HomeWidgetLayoutItem[]) => {
    setItems(next);
    saveHomeLayout(userId, next);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    persist(arrayMove(items, oldIndex, newIndex));
  };

  const addWidget = (id: HomeWidgetId) => {
    if (items.some((i) => i.id === id)) return;
    const def = HOME_WIDGET_CATALOG.find((w) => w.id === id)!;
    persist([...items, { id, span: def.defaultSpan }]);
  };

  const removeWidget = (id: HomeWidgetId) => {
    persist(items.filter((i) => i.id !== id));
  };

  const toggleSpan = (id: HomeWidgetId) => {
    persist(
      items.map((i) => (i.id === id ? { ...i, span: i.span === "full" ? "half" : "full" } : i)),
    );
  };

  const handleReset = () => {
    setItems(resetHomeLayout(userId));
  };

  const activeSet = new Set(items.map((i) => i.id));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="secondary"
            onClick={goHome}
            leftIcon={<ArrowLeft className="h-4 w-4" />}
          >
            {t("home.customize.backHome")}
          </Button>
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <LayoutGrid className="h-5 w-5 text-brand-500" />
              {t("home.customize.title")}
            </h1>
            <p className="text-xs text-text-secondary">{t("home.customize.subtitle")}</p>
          </div>
        </div>

        <Button
          size="sm"
          variant="ghost"
          onClick={handleReset}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
        >
          {t("home.customize.resetDefault")}
        </Button>
      </div>

      <div className="rounded-xl border border-border-default bg-bg-elevated px-4 py-3 text-xs text-text-secondary">
        {t("home.customize.fixedBlocksNotice")}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Colonne gauche : cartes actives réordonnables par Drag & Drop */}
        <Card className="lg:col-span-3">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">{t("home.customize.activeTitle")}</CardTitle>
              <Badge variant="brand">{items.length}</Badge>
            </div>
            <CardDescription>{t("home.customize.activeSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                {t("home.customize.emptyActive")}
              </p>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={items.map((i) => i.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="flex flex-col gap-2.5">
                    {items.map((item) => (
                      <SortableWidgetRow
                        key={item.id}
                        item={item}
                        onToggleSpan={() => toggleSpan(item.id)}
                        onRemove={() => removeWidget(item.id)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </CardContent>
        </Card>

        {/* Colonne droite : catalogue complet des cartes disponibles */}
        <Card className="self-start lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm">{t("home.customize.catalogTitle")}</CardTitle>
            <CardDescription>{t("home.customize.catalogSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            {HOME_WIDGET_CATALOG.map((def) => {
              const Icon = getWidgetIcon(def.id);
              const isAdded = activeSet.has(def.id);
              return (
                <div
                  key={def.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-border-default bg-bg-primary p-3"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${def.accentClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-text-primary">{t(def.titleKey)}</p>
                      <p className="mt-0.5 text-[11px] text-text-muted">{t(def.descriptionKey)}</p>
                    </div>
                  </div>
                  {isAdded ? (
                    <Badge variant="success" className="shrink-0">
                      <Check className="h-3 w-3" />
                      {t("home.customize.added")}
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => addWidget(def.id)}
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                    >
                      {t("home.customize.add")}
                    </Button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
