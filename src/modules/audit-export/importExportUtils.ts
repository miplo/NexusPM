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

export async function exportProjectToPdf(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
): Promise<string> {
  const doc = new jsPDF({ orientation: "landscape" });
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const doneCount = tasks.filter((t) => doneIds.has(t.statusId)).length;
  const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  doc.setFontSize(16);
  doc.text(`NexusPM — Rapport Projet : ${project.name}`, 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(100);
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
    23,
  );

  const rows = buildFlatRows(tasks, statuses, users);
  autoTable(doc, {
    startY: 28,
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
