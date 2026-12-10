import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import {
  ipcClient,
  type CustomField,
  type ImportedTaskRow,
  type Project,
  type ProjectStatus,
  type TaskPriority,
  type TaskSummary,
  type UserProfile,
} from "@core/ipc/client";
import { formatDuration } from "@modules/views/filterUtils";
import {
  renderChartsSectionToPdf,
  type CapturedPdfChart,
} from "./pdfChartCapture";

function safeFileSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase() || "nexuspm"
  );
}

function stripHtmlForExport(raw: string): string {
  if (!raw) return "";
  if (!/<[a-z][\s\S]*>/i.test(raw)) return raw;
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildFlatRows(
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return tasks.map((t) => {
    const parentTitle = t.parentTaskId ? (byId.get(t.parentTaskId)?.title ?? "") : "";
    return {
      Titre: t.parentTaskId ? `↳ ${t.title}` : t.title,
      TacheParente: parentTitle,
      Description: stripHtmlForExport(t.description),
      Statut: statuses.find((s) => s.id === t.statusId)?.name ?? "",
      Priorite: t.priority,
      Assigne: users.find((u) => u.id === t.assigneeId)?.displayName ?? "",
      Debut: t.startDate ?? "",
      Echeance: t.dueDate ?? "",
      EstimationMin: t.estimatedMinutes ?? "",
      TempsPasse: formatDuration(t.trackedSeconds),
      Jalon: t.isMilestone ? "Oui" : "Non",
    };
  });
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "");
  if (str.includes(",") || str.includes(";") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportTasksToCsv(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
): Promise<string> {
  const rows = buildFlatRows(tasks, statuses, users);
  const headers = [
    "Titre",
    "TacheParente",
    "Description",
    "Statut",
    "Priorite",
    "Assigne",
    "Debut",
    "Echeance",
    "EstimationMin",
    "TempsPasse",
    "Jalon",
  ] as const;

  const lines = [
    headers.join(";"),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(";")),
  ];
  const bytes = new TextEncoder().encode("\uFEFF" + lines.join("\r\n"));
  return ipcClient.saveExportFile(
    `${safeFileSlug(project.name)}_taches.csv`,
    bytes,
    "text/csv;charset=utf-8;",
  );
}

export async function exportProjectToExcel(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  customFields: CustomField[],
  users: UserProfile[],
): Promise<string> {
  const wb = XLSX.utils.book_new();
  const flatRows = buildFlatRows(tasks, statuses, users);
  const wsTasks = XLSX.utils.json_to_sheet(flatRows);
  XLSX.utils.book_append_sheet(wb, wsTasks, "Taches");

  const wsStatuses = XLSX.utils.json_to_sheet(
    statuses.map((s) => ({
      Nom: s.name,
      Categorie: s.category,
      Couleur: s.color,
      Ordre: s.position,
    })),
  );
  XLSX.utils.book_append_sheet(wb, wsStatuses, "Statuts");

  if (customFields.length > 0) {
    const wsFields = XLSX.utils.json_to_sheet(
      customFields.map((f) => ({
        Nom: f.name,
        Type: f.fieldType,
        Requis: f.isRequired ? "Oui" : "Non",
        Options: f.options.join(", "),
      })),
    );
    XLSX.utils.book_append_sheet(wb, wsFields, "ChampsCustom");
  }

  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return ipcClient.saveExportFile(
    `${safeFileSlug(project.name)}.xlsx`,
    new Uint8Array(out),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
}

export interface ProjectPdfExportOptions {
  charts?: CapturedPdfChart[];
  includeKpiBar?: boolean;
}

function drawPdfKpiStrip(
  doc: jsPDF,
  items: { label: string; value: string; accentRgb: [number, number, number] }[],
  startY: number,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 5;
  const boxW = (pageWidth - marginX * 2 - gap * (items.length - 1)) / items.length;
  const boxH = 16;

  items.forEach((item, idx) => {
    const x = marginX + idx * (boxW + gap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, startY, boxW, boxH, 2, 2, "FD");

    doc.setFillColor(...item.accentRgb);
    doc.roundedRect(x, startY, 2.2, boxH, 1, 1, "F");

    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + 5, startY + 5.5);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(item.value, x + 5, startY + 12.5);
  });

  return startY + boxH + 6;
}

export async function exportProjectToPdf(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
  options?: ProjectPdfExportOptions,
): Promise<string> {
  const doc = new jsPDF({ orientation: "landscape" });
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const todayIso = new Date().toISOString().slice(0, 10);
  const doneCount = tasks.filter((t) => doneIds.has(t.statusId)).length;
  const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;
  const overdueCount = tasks.filter(
    (t) => t.dueDate && t.dueDate < todayIso && !doneIds.has(t.statusId),
  ).length;
  const milestonesCount = tasks.filter((t) => t.isMilestone).length;
  const trackedHours =
    Math.round((tasks.reduce((sum, x) => sum + x.trackedSeconds, 0) / 3600) * 10) / 10;
  const estimatedHours =
    Math.round((tasks.reduce((sum, x) => sum + (x.estimatedMinutes ?? 0), 0) / 60) * 10) / 10;

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`NexusPM — Rapport Projet : ${project.name}`, 14, 16);
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  const datesLine = [
    project.startDate ? `Debut : ${project.startDate}` : null,
    project.dueDate ? `Echeance : ${project.dueDate}` : null,
    project.endDate ? `Fin reelle : ${project.endDate}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
  doc.text(
    `Genere le ${new Date().toLocaleDateString("fr-FR")} | Taches : ${tasks.length} | Avancement : ${pct}%${datesLine ? ` | ${datesLine}` : ""}`,
    14,
    22.5,
  );

  let cursorY = 28;
  const charts = options?.charts ?? [];

  if (options?.includeKpiBar || charts.length > 0) {
    cursorY = drawPdfKpiStrip(
      doc,
      [
        { label: "Avancement", value: `${pct}% (${doneCount}/${tasks.length})`, accentRgb: [16, 185, 129] },
        { label: "En retard", value: String(overdueCount), accentRgb: [244, 63, 94] },
        { label: "Passe / Estime", value: `${trackedHours}h / ${estimatedHours}h`, accentRgb: [99, 102, 241] },
        { label: "Jalons", value: String(milestonesCount), accentRgb: [245, 158, 11] },
      ],
      cursorY,
    );
  }

  if (charts.length > 0) {
    cursorY = renderChartsSectionToPdf(doc, charts, "Graphiques du tableau de bord", cursorY);
    if (cursorY > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      cursorY = 16;
    } else {
      cursorY += 2;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text("Detail des taches", 14, cursorY);
    cursorY += 4;
  }

  const rows = buildFlatRows(tasks, statuses, users);
  autoTable(doc, {
    startY: cursorY,
    head: [["Titre", "Statut", "Priorite", "Assigne", "Debut", "Echeance", "Temps", "Jalon"]],
    body: rows.map((r) => [
      r.Titre,
      r.Statut,
      r.Priorite,
      r.Assigne || "-",
      r.Debut || "-",
      r.Echeance || "-",
      r.TempsPasse,
      r.Jalon,
    ]),
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [79, 70, 229] },
  });

  const pdfBytes = new Uint8Array(doc.output("arraybuffer"));
  return ipcClient.saveExportFile(
    `${safeFileSlug(project.name)}_rapport.pdf`,
    pdfBytes,
    "application/pdf",
  );
}

export interface HomePdfProjectRow {
  projectName: string;
  spaceName: string;
  done: number;
  total: number;
  overdue: number;
  pct: number;
  dueDate: string | null;
}

export interface HomePdfDeadlineRow {
  taskTitle: string;
  projectName: string;
  dueDate: string;
  isOverdue: boolean;
}

export interface HomePdfExportParams {
  userName: string;
  spacesCount: number;
  activeProjectsCount: number;
  templatesCount: number;
  totalTasks: number;
  completionPct: number;
  charts: CapturedPdfChart[];
  projects: HomePdfProjectRow[];
  deadlines: HomePdfDeadlineRow[];
}

export async function exportHomeToPdf(params: HomePdfExportParams): Promise<string> {
  const doc = new jsPDF({ orientation: "landscape" });

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text("NexusPM — Tableau de bord Accueil", 14, 16);
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Genere le ${new Date().toLocaleDateString("fr-FR")} | Utilisateur : ${params.userName} | Taches totales : ${params.totalTasks}`,
    14,
    22.5,
  );

  let cursorY = drawPdfKpiStrip(
    doc,
    [
      { label: "Espaces", value: String(params.spacesCount), accentRgb: [99, 102, 241] },
      { label: "Projets actifs", value: String(params.activeProjectsCount), accentRgb: [16, 185, 129] },
      { label: "Modeles", value: String(params.templatesCount), accentRgb: [139, 92, 246] },
      {
        label: "Avancement global",
        value: `${params.completionPct}% (${params.totalTasks} taches)`,
        accentRgb: [59, 130, 246],
      },
    ],
    28,
  );

  if (params.charts.length > 0) {
    cursorY = renderChartsSectionToPdf(doc, params.charts, "Graphiques de synthese", cursorY);
  }

  if (params.projects.length > 0) {
    if (cursorY > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      cursorY = 16;
    } else {
      cursorY += 2;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text("Projets actifs & progression", 14, cursorY);
    cursorY += 4;

    autoTable(doc, {
      startY: cursorY,
      head: [["Projet", "Espace", "Terminees / Total", "En retard", "Avancement", "Echeance"]],
      body: params.projects.map((p) => [
        p.projectName,
        p.spaceName,
        `${p.done} / ${p.total}`,
        String(p.overdue),
        `${p.pct}%`,
        p.dueDate ?? "-",
      ]),
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [79, 70, 229] },
    });

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    cursorY = (lastY ?? cursorY) + 8;
  }

  if (params.deadlines.length > 0) {
    if (cursorY > doc.internal.pageSize.getHeight() - 42) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text("Echeances proches & retards", 14, cursorY);
    cursorY += 4;

    autoTable(doc, {
      startY: cursorY,
      head: [["Tache", "Projet", "Echeance", "Statut"]],
      body: params.deadlines.map((d) => [
        d.taskTitle,
        d.projectName,
        d.dueDate,
        d.isOverdue ? "En retard" : "Proche",
      ]),
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [245, 158, 11] },
    });
  }

  const pdfBytes = new Uint8Array(doc.output("arraybuffer"));
  return ipcClient.saveExportFile(
    `nexuspm_accueil_${new Date().toISOString().slice(0, 10)}.pdf`,
    pdfBytes,
    "application/pdf",
  );
}

export async function downloadJsonBackup(projectName: string, payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
  return ipcClient.saveExportFile(
    `${safeFileSlug(projectName)}_backup.json`,
    bytes,
    "application/json;charset=utf-8;",
  );
}

function normalizePriority(raw: unknown): TaskPriority {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "urgent" || s === "urgente") return "urgent";
  if (s === "high" || s === "haute") return "high";
  if (s === "low" || s === "basse") return "low";
  return "normal";
}

function pickField(record: Record<string, unknown>, keys: string[]): string {
  for (const [k, v] of Object.entries(record)) {
    const clean = k
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (keys.includes(clean) && v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
}

export async function parseCsvOrExcelTasks(file: File): Promise<ImportedTaskRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = wb.Sheets[firstSheetName];
  if (!sheet) return [];

  const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const rows: ImportedTaskRow[] = [];

  for (const rec of records) {
    const title = pickField(rec, ["titre", "title", "nom", "name", "tache", "task"]);
    if (!title) continue;
    const estRaw = pickField(rec, ["estimationmin", "estimation", "estimate", "estimated_minutes"]);
    const estNum = estRaw ? Number(estRaw) : NaN;
    const milestoneRaw = pickField(rec, ["jalon", "milestone"]).toLowerCase();

    rows.push({
      title,
      description: pickField(rec, ["description", "desc"]) || undefined,
      statusName: pickField(rec, ["statut", "status"]) || undefined,
      priority: normalizePriority(pickField(rec, ["priorite", "priority"])),
      startDate: pickField(rec, ["debut", "start", "start_date", "startdate"]) || undefined,
      dueDate: pickField(rec, ["echeance", "due", "due_date", "duedate"]) || undefined,
      estimatedMinutes: Number.isFinite(estNum) && estNum > 0 ? Math.round(estNum) : undefined,
      isMilestone:
        milestoneRaw === "oui" ||
        milestoneRaw === "yes" ||
        milestoneRaw === "true" ||
        milestoneRaw === "1",
    });
  }

  return rows;
}
