import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import type {
  CustomField,
  ImportedTaskRow,
  Project,
  ProjectStatus,
  TaskPriority,
  TaskSummary,
  UserProfile,
} from "@core/ipc/client";
import { formatDuration } from "@modules/views/filterUtils";

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function safeFileSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase() || "nexuspm";
}

function buildFlatRows(
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
) {
  return tasks.map((t) => ({
    Titre: t.title,
    Description: t.description,
    Statut: statuses.find((s) => s.id === t.statusId)?.name ?? "",
    Priorite: t.priority,
    Assigne: users.find((u) => u.id === t.assigneeId)?.displayName ?? "",
    Debut: t.startDate ?? "",
    Echeance: t.dueDate ?? "",
    EstimationMin: t.estimatedMinutes ?? "",
    TempsPasse: formatDuration(t.trackedSeconds),
    Jalon: t.isMilestone ? "Oui" : "Non",
  }));
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTasksToCsv(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
): void {
  const rows = buildFlatRows(tasks, statuses, users);
  const headers = [
    "Titre",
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
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, `${safeFileSlug(project.name)}_taches.csv`);
}

export function exportProjectToExcel(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  customFields: CustomField[],
  users: UserProfile[],
): void {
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
  triggerDownload(
    new Blob([out], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${safeFileSlug(project.name)}.xlsx`,
  );
}

export function exportProjectToPdf(
  project: Project,
  tasks: TaskSummary[],
  statuses: ProjectStatus[],
  users: UserProfile[],
): void {
  const doc = new jsPDF({ orientation: "landscape" });
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const doneCount = tasks.filter((t) => doneIds.has(t.statusId)).length;
  const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  doc.setFontSize(16);
  doc.text(`NexusPM — Rapport Projet : ${project.name}`, 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(
    `Genere le ${new Date().toLocaleDateString("fr-FR")} | Taches : ${tasks.length} | Avancement : ${pct}%`,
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

  doc.save(`${safeFileSlug(project.name)}_rapport.pdf`);
}

export function downloadJsonBackup(projectName: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  triggerDownload(blob, `${safeFileSlug(projectName)}_backup.json`);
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
      isMilestone: milestoneRaw === "oui" || milestoneRaw === "yes" || milestoneRaw === "true" || milestoneRaw === "1",
    });
  }

  return rows;
}
