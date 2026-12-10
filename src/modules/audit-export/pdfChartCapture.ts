import type { jsPDF } from "jspdf";

export interface PdfChartLegendItem {
  label: string;
  color: string;
  value?: string;
}

export interface CapturedPdfChart {
  title: string;
  span: "half" | "full";
  dataUrl: string;
  width: number;
  height: number;
  legend: PdfChartLegendItem[];
}

function parseRgbLuminance(color: string): number | null {
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  const r = Number(m[1]) / 255;
  const g = Number(m[2]) / 255;
  const b = Number(m[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hexToRgbTuple(color: string): [number, number, number] {
  const clean = color.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [99, 102, 241];
}

function cloneAndPrepareSvg(svg: SVGSVGElement, width: number, height: number): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  if (!clone.getAttribute("viewBox")) {
    clone.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }

  // Inline les styles utiles et garantit un contraste lisible sur fond blanc (même si l'UI est en thème sombre)
  const origNodes = svg.querySelectorAll("*");
  const cloneNodes = clone.querySelectorAll("*");
  const count = Math.min(origNodes.length, cloneNodes.length);

  for (let i = 0; i < count; i += 1) {
    const origEl = origNodes[i]!;
    const cloneEl = cloneNodes[i]!;
    const tag = origEl.tagName.toLowerCase();

    if (tag === "text" || tag === "tspan") {
      const computed = window.getComputedStyle(origEl);
      const fill = computed.fill || cloneEl.getAttribute("fill") || "#334155";
      const lum = parseRgbLuminance(fill);
      const readableFill =
        !fill || fill === "none" || fill === "currentcolor" || (lum !== null && lum > 0.62)
          ? "#334155"
          : fill;
      cloneEl.setAttribute("fill", readableFill);
      if (tag === "text") {
        cloneEl.setAttribute("font-family", "Segoe UI, Arial, Helvetica, sans-serif");
        if (computed.fontSize) {
          cloneEl.setAttribute("font-size", computed.fontSize);
        }
      }
    } else if (tag === "line" || tag === "path") {
      const cls = origEl.getAttribute("class") ?? "";
      if (cls.includes("recharts-cartesian-grid") || origEl.closest(".recharts-cartesian-grid")) {
        cloneEl.setAttribute("stroke", "#CBD5E1");
        cloneEl.setAttribute("stroke-opacity", "0.6");
      } else if (cls.includes("recharts-cartesian-axis-line") || cls.includes("recharts-cartesian-axis-tick-line")) {
        cloneEl.setAttribute("stroke", "#94A3B8");
      }
    }
  }

  return new XMLSerializer().serializeToString(clone);
}

async function rasterizeSvgToPng(
  svg: SVGSVGElement,
  width: number,
  height: number,
): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;

  const svgXml = cloneAndPrepareSvg(svg, width, height);
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`;

  return new Promise<string | null>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(null), 3000);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        finish(canvas.toDataURL("image/png"));
      } catch {
        finish(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };

    img.src = svgDataUrl;
  });
}

function parseLegendAttr(raw: string | null): PdfChartLegendItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PdfChartLegendItem =>
        Boolean(item) && typeof item.label === "string" && typeof item.color === "string",
    );
  } catch {
    return [];
  }
}

/**
 * Capture tous les graphiques Recharts actuellement affichés dans la zone ciblée
 * (Tableau de bord projet ou Page d'Accueil) sous forme d'images PNG haute résolution.
 */
export async function captureChartsFromScope(
  scope: "project-dashboard" | "home",
): Promise<CapturedPdfChart[]> {
  if (typeof document === "undefined") return [];
  const root = document.querySelector(`[data-pdf-charts-scope="${scope}"]`);
  if (!root) return [];

  const cards = Array.from(root.querySelectorAll<HTMLElement>("[data-pdf-chart-card]"));
  const results: CapturedPdfChart[] = [];

  for (const card of cards) {
    const svg = card.querySelector<SVGSVGElement>("svg.recharts-surface");
    if (!svg) continue;

    const rect = svg.getBoundingClientRect();
    const attrW = Number(svg.getAttribute("width")) || 0;
    const attrH = Number(svg.getAttribute("height")) || 0;
    const width = Math.round(rect.width > 10 ? rect.width : attrW);
    const height = Math.round(rect.height > 10 ? rect.height : attrH);
    if (width <= 10 || height <= 10) continue;

    const dataUrl = await rasterizeSvgToPng(svg, width, height);
    if (!dataUrl) continue;

    results.push({
      title: card.getAttribute("data-pdf-chart-title") ?? "",
      span: card.getAttribute("data-pdf-chart-span") === "full" ? "full" : "half",
      dataUrl,
      width,
      height,
      legend: parseLegendAttr(card.getAttribute("data-pdf-chart-legend")),
    });
  }

  return results;
}

/**
 * Dessine les graphiques capturés en grille propre (1 ou 2 colonnes) dans un document jsPDF paysage.
 * Retourne la coordonnée Y disponible après le dernier graphique.
 */
export function renderChartsSectionToPdf(
  doc: jsPDF,
  charts: CapturedPdfChart[],
  sectionTitle: string,
  startY: number,
): number {
  if (charts.length === 0) return startY;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const marginBottom = 14;
  const contentWidth = pageWidth - marginX * 2;
  const colGap = 6;
  const halfWidth = (contentWidth - colGap) / 2;

  let cursorY = startY;

  // Titre de section
  if (cursorY + 68 > pageHeight - marginBottom) {
    doc.addPage();
    cursorY = 16;
  }
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.text(sectionTitle, marginX, cursorY);
  cursorY += 5;

  // Regrouper les cartes en lignes (1 carte full ou jusqu'à 2 cartes half)
  const rows: CapturedPdfChart[][] = [];
  let idx = 0;
  while (idx < charts.length) {
    const current = charts[idx]!;
    if (current.span === "full") {
      rows.push([current]);
      idx += 1;
    } else {
      const next = charts[idx + 1];
      if (next && next.span !== "full") {
        rows.push([current, next]);
        idx += 2;
      } else {
        rows.push([current]);
        idx += 1;
      }
    }
  }

  for (const row of rows) {
    const hasLegend = row.some((c) => c.legend.length > 0);
    const cardHeight = hasLegend ? 72 : 62;
    const rowGap = 6;

    if (cursorY + cardHeight > pageHeight - marginBottom) {
      doc.addPage();
      cursorY = 16;
    }

    row.forEach((chart, colIdx) => {
      const isFull = chart.span === "full" || row.length === 1;
      const boxW = isFull ? contentWidth : halfWidth;
      const boxX = marginX + colIdx * (halfWidth + colGap);
      const boxY = cursorY;

      // Cadre de carte
      doc.setDrawColor(226, 232, 240);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(boxX, boxY, boxW, cardHeight, 2.5, 2.5, "FD");

      // Titre du graphique
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      const safeTitle = chart.title.length > 70 ? `${chart.title.slice(0, 67)}...` : chart.title;
      doc.text(safeTitle, boxX + 4, boxY + 6.5);

      // Zone image (conserve le ratio sans déformation)
      const padX = 4;
      const imgTop = boxY + 9;
      const legendAreaH = chart.legend.length > 0 ? 11 : 3;
      const maxImgW = boxW - padX * 2;
      const maxImgH = cardHeight - (imgTop - boxY) - legendAreaH;
      const ratio = chart.width / Math.max(1, chart.height);

      let drawW = maxImgW;
      let drawH = drawW / ratio;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        drawW = drawH * ratio;
      }
      const drawX = boxX + (boxW - drawW) / 2;
      const drawY = imgTop + (maxImgH - drawH) / 2;

      try {
        doc.addImage(chart.dataUrl, "PNG", drawX, drawY, drawW, drawH);
      } catch {
        // Ignore si une image est invalide
      }

      // Légende en bas de carte
      if (chart.legend.length > 0) {
        const legendY = boxY + cardHeight - 5;
        let lx = boxX + 4;
        const maxLx = boxX + boxW - 4;
        doc.setFontSize(7.5);
        for (const item of chart.legend) {
          const text = item.value ? `${item.label} (${item.value})` : item.label;
          const textW = doc.getTextWidth(text);
          const itemW = 3.5 + textW + 4;
          if (lx + itemW > maxLx) break;

          const [r, g, b] = hexToRgbTuple(item.color);
          doc.setFillColor(r, g, b);
          doc.circle(lx + 1.2, legendY - 1.1, 1.1, "F");

          doc.setTextColor(71, 85, 105);
          doc.text(text, lx + 3.4, legendY);
          lx += itemW;
        }
      }
    });

    cursorY += cardHeight + rowGap;
  }

  return cursorY;
}
