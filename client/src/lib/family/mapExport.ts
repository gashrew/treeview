/**
 * Landscape PDF of the relationship map. The chart is rebuilt as a standalone
 * SVG with inline styles (no page CSS), then drawn into the PDF as vectors, so
 * text stays sharp at any print size.
 */

export interface ExportNode {
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  dates: string;
  onPath: boolean;
  monarch: boolean;
  flagged: boolean;
  endpoint: "A" | "B" | "";
}

export interface ExportEdge {
  path: string;
  kind: string;
  status: string;
  onPath: boolean;
  arrow: boolean;
  label: string;
  labelX: number;
  labelY: number;
  junctions: { x: number; y: number }[];
}

export interface ExportMap {
  /** Top-left of the drawn area (defaults to 0,0); lets the PDF crop to the chart. */
  originX?: number;
  originY?: number;
  width: number;
  height: number;
  nodes: ExportNode[];
  edges: ExportEdge[];
}

const BLUE = "#176bd1";
const GREY = "#9eafc1";
const FONT = "Helvetica, Arial, sans-serif";

const esc = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Wrap a name into at most two lines that fit the card, using an average glyph width. */
export function wrapName(name: string, width: number, fontSize = 12): string[] {
  const perLine = Math.max(6, Math.floor(width / (fontSize * 0.56)));
  const words = name.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= perLine) current = next;
    else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= 2) return lines.map(line => (line.length > perLine ? line.slice(0, perLine - 1) + "…" : line));
  const second = lines.slice(1).join(" ");
  return [lines[0], second.length > perLine ? second.slice(0, perLine - 1) + "…" : second];
}

/** Wrap text into at most `max` lines; the last line ends with "…" if anything was left out. */
export function fitLines(text: string, width: number, fontSize: number, max: number): string[] {
  if (!text || max < 1) return [];
  const perLine = Math.max(6, Math.floor(width / (fontSize * 0.56)));
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= perLine) current = next;
    else {
      if (current) lines.push(current);
      current = word.length > perLine ? word.slice(0, perLine) : word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  const last = kept[max - 1];
  kept[max - 1] = (last.length >= perLine ? last.slice(0, perLine - 1) : last) + "…";
  return kept;
}

export function mapToSvg(map: ExportMap): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${map.width}" height="${map.height}" viewBox="${map.originX ?? 0} ${map.originY ?? 0} ${map.width} ${map.height}">`,
    `<defs>`,
    ...[["grey", GREY], ["blue", BLUE]].map(
      ([id, colour]) =>
        `<marker id="arrow-${id}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L7,3.5 L0,7 Z" fill="${colour}"/></marker>`
    ),
    `</defs>`,
    `<rect x="${map.originX ?? 0}" y="${map.originY ?? 0}" width="${map.width}" height="${map.height}" fill="#ffffff"/>`
  );
  // Background lines first, the connecting route on top.
  const edges = [...map.edges].sort((a, b) => Number(a.onPath) - Number(b.onPath));
  for (const edge of edges) {
    const colour = edge.onPath ? BLUE : edge.kind === "marriage" ? "#7e8eaa" : GREY;
    const width = edge.onPath ? 2.7 : 1.6;
    const dashed = edge.kind === "coparent" || edge.status === "annulled" || edge.status === "uncertain";
    const marker = edge.arrow ? ` marker-end="url(#arrow-${edge.onPath ? "blue" : "grey"})"` : "";
    parts.push(
      `<path d="${esc(edge.path)}" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="${esc(edge.path)}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dashed ? ' stroke-dasharray="5 4"' : ""}${marker}/>`
    );
    for (const point of edge.junctions)
      parts.push(`<circle cx="${point.x}" cy="${point.y}" r="3" fill="${edge.onPath ? BLUE : GREY}" stroke="#ffffff" stroke-width="1"/>`);
    if (edge.label)
      parts.push(
        `<text x="${edge.labelX}" y="${edge.labelY}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${edge.onPath ? BLUE : "#52677f"}"${edge.onPath ? ' font-weight="bold"' : ""}>${esc(edge.label)}</text>`
      );
  }
  for (const node of map.nodes) {
    const fill = node.monarch ? "#fffbef" : node.onPath ? "#f4f8ff" : "#ffffff";
    const stroke = node.onPath ? BLUE : "#c9d6e4";
    parts.push(
      `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${node.onPath ? 2 : 1}"${node.flagged ? ' stroke-dasharray="4 3"' : ""}/>`,
      `<rect x="${node.x}" y="${node.y + 3}" width="3" height="${node.height - 6}" fill="${node.monarch ? "#d3ad3e" : node.onPath ? BLUE : "#c9d6e4"}"/>`
    );
    const lines = wrapName(node.name, node.width - 24);
    const dateCount = Math.min(fitLines(node.dates, node.width - 24, 9.5, 3 - lines.length).length, 3 - lines.length);
    const top = node.y + node.height / 2 - (lines.length * 14 + dateCount * 11) / 2 + 10;
    lines.forEach((line, index) =>
      parts.push(
        `<text x="${node.x + 12}" y="${top + index * 14}" font-family="${FONT}" font-size="12" font-weight="bold" fill="#1d2b3a">${esc(line)}</text>`
      )
    );
    const dateLines = fitLines(node.dates, node.width - 24, 9.5, 3 - lines.length);
    dateLines.forEach((line, index) =>
      parts.push(
        `<text x="${node.x + 12}" y="${top + lines.length * 14 + 2 + index * 11}" font-family="${FONT}" font-size="9.5" fill="#5b6b7d">${esc(line)}</text>`
      )
    );
    const badges = [node.endpoint, node.flagged ? "!" : ""].filter(Boolean);
    badges.forEach((badge, index) => {
      const cx = node.x + node.width - 10 - index * 16;
      const cy = node.y + 9;
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="7" fill="${badge === "!" ? "#d97706" : BLUE}"/>`,
        `<text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-family="${FONT}" font-size="9" font-weight="bold" fill="#ffffff">${badge}</text>`
      );
    });
  }
  parts.push("</svg>");
  return parts.join("");
}

export type PageSize = "a4" | "a3";
export type Orientation = "landscape" | "portrait";

/** Page dimensions in mm. */
export function pageMm(page: PageSize, orientation: Orientation): [number, number] {
  const [long, short] = page === "a3" ? [420, 297] : [297, 210];
  return orientation === "landscape" ? [long, short] : [short, long];
}

export interface PdfHeader {
  title: string;
  connection: string[];
  footnote: string;
}

/** Build and download the PDF. Browser only. */
export async function downloadMapPdf(
  map: ExportMap,
  header: PdfHeader,
  page: PageSize,
  filename: string,
  orientation: Orientation = "landscape"
): Promise<void> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const pdf = new jsPDF({ orientation, unit: "mm", format: page });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 10;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(header.title, margin, margin + 5);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(60, 75, 95);
  let y = margin + 11;
  const connection = pdf.splitTextToSize(header.connection.join("  ·  "), pageW - margin * 2) as string[];
  for (const line of connection.slice(0, 4)) {
    pdf.text(line, margin, y);
    y += 4;
  }
  const footY = pageH - margin + 4;
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 112, 128);
  pdf.text(pdf.splitTextToSize(header.footnote, pageW - margin * 2) as string[], margin, footY - 3);

  const top = y + 2;
  const availW = pageW - margin * 2;
  const availH = footY - 8 - top;
  const scale = Math.min(availW / map.width, availH / map.height);
  const drawW = map.width * scale;
  const drawH = map.height * scale;
  const element = new DOMParser().parseFromString(mapToSvg(map), "image/svg+xml").documentElement;
  await svg2pdf(element, pdf, { x: margin + (availW - drawW) / 2, y: top, width: drawW, height: drawH });
  pdf.save(filename);
}

/** Card text size in points once fitted, to warn when a map is too big for the page. */
export function fittedTextSize(map: ExportMap, page: PageSize, orientation: Orientation = "landscape"): number {
  const [w, h] = pageMm(page, orientation);
  const scale = Math.min((w - 20) / map.width, (h - 45) / map.height); // mm per px
  return 12 * scale * 2.835; // 1 mm = 2.835 pt
}
