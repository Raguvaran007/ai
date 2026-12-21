import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as archiverPkg from 'archiver';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import sanitizeHtml from 'sanitize-html';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { generatedArtifacts } from '../db/schema.ts';
import { FAST_MODEL_ID, ai } from './ai-client.ts';
import { sanitizeCsvCell } from './security.ts';

export type ArtifactKind =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'txt'
  | 'md'
  | 'json'
  | 'html'
  | 'zip'
  | 'svg'
  | 'image';

export interface DocumentTheme {
  accentHex: string; // e.g. "#06B6D4"
  headerBgHex: string; // e.g. "#0F172A"
  fontFamily?: 'sans' | 'serif';
  layout?: 'portrait' | 'landscape';
  slideStyle?: 'dark' | 'light';
}

export interface StructuredDocSpec {
  title: string;
  subtitle?: string;
  sections: Array<{
    heading: string;
    paragraphs?: string[];
    bullets?: string[];
    table?: { headers: string[]; rows: string[][] };
  }>;
  theme?: DocumentTheme;
}

export interface StructuredSheetSpec {
  title: string;
  sheets: Array<{
    name: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }>;
  theme?: DocumentTheme;
}

export interface StructuredDeckSpec {
  title: string;
  subtitle?: string;
  slides: Array<{
    title: string;
    bullets: string[];
    table?: { headers: string[]; rows: string[][] };
    note?: string;
  }>;
  theme?: DocumentTheme;
}

export interface SavedArtifactDTO {
  id: number;
  kind: ArtifactKind;
  filename: string;
  title: string;
  mimeType: string;
  fileSize: number;
  downloadUrl: string;
  previewUrl: string;
  previewText?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

const ARTIFACT_ROOT = path.resolve(process.cwd(), 'data', 'artifacts');

const FONT_PATHS = {
  latinRegular: '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  latinBold: '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  tamilRegular: '/usr/share/fonts/truetype/noto/NotoSansTamil-Regular.ttf',
  tamilBold: '/usr/share/fonts/truetype/noto/NotoSansTamil-Bold.ttf',
  serifRegular: '/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf',
  serifBold: '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf',
  tamilSerifRegular: '/usr/share/fonts/truetype/noto/NotoSerifTamil-Regular.ttf',
  tamilSerifBold: '/usr/share/fonts/truetype/noto/NotoSerifTamil-Bold.ttf',
};

const HAS_LATIN_NOTO = fsSync.existsSync(FONT_PATHS.latinRegular) && fsSync.existsSync(FONT_PATHS.latinBold);
const HAS_TAMIL_NOTO = fsSync.existsSync(FONT_PATHS.tamilRegular) && fsSync.existsSync(FONT_PATHS.tamilBold);

function cleanHex(hex: string | undefined, fallback: string): string {
  if (!hex) return fallback;
  const normalized = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(normalized)) return `#${normalized.toUpperCase()}`;
  return fallback;
}

function resolveTheme(input?: DocumentTheme | null, hintText?: string): DocumentTheme {
  const lower = (hintText || '').toLowerCase();
  let accent = cleanHex(input?.accentHex, '#8B5CF6');
  let headerBg = cleanHex(input?.headerBgHex, '#0F172A');
  let fontFamily: 'sans' | 'serif' = input?.fontFamily === 'serif' ? 'serif' : 'sans';
  let layout: 'portrait' | 'landscape' = input?.layout === 'landscape' ? 'landscape' : 'portrait';
  let slideStyle: 'dark' | 'light' = input?.slideStyle === 'dark' ? 'dark' : 'light';

  if (/\b(blue|navy|corporate)\b/.test(lower)) {
    accent = '#2563EB';
    headerBg = '#0F172A';
  } else if (/\b(cyan|teal|aqua)\b/.test(lower)) {
    accent = '#06B6D4';
    headerBg = '#0F172A';
  } else if (/\b(green|emerald|nature)\b/.test(lower)) {
    accent = '#059669';
    headerBg = '#064E3B';
  } else if (/\b(pink|rose|romantic)\b/.test(lower)) {
    accent = '#DB2777';
    headerBg = '#1F1625';
  } else if (/\b(orange|amber|gold|warm)\b/.test(lower)) {
    accent = '#D97706';
    headerBg = '#1C1917';
  } else if (/\b(red|crimson|maroon)\b/.test(lower)) {
    accent = '#DC2626';
    headerBg = '#1F1215';
  } else if (/\b(minimal|classic|black|monochrome)\b/.test(lower)) {
    accent = '#334155';
    headerBg = '#0F172A';
  }

  if (/\b(serif|classic\s+font|times|georgia|formal\s+font)\b/.test(lower)) fontFamily = 'serif';
  if (/\b(landscape|wide)\b/.test(lower)) layout = 'landscape';
  if (/\b(portrait)\b/.test(lower)) layout = 'portrait';
  if (/\b(dark\s+theme|dark\s+mode|dark\s+slides|dark\s+design)\b/.test(lower)) slideStyle = 'dark';
  if (/\b(light\s+theme|light\s+slides|white\s+background)\b/.test(lower)) slideStyle = 'light';

  return { accentHex: accent, headerBgHex: headerBg, fontFamily, layout, slideStyle };
}

function safeFilename(raw: string, fallbackExt: string): string {
  const base = raw
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  if (!base) return `vektor_artifact.${fallbackExt}`;
  return base.toLowerCase().endsWith(`.${fallbackExt}`) ? base : `${base}.${fallbackExt}`;
}

export function sanitizeSvgMarkup(raw: string): string {
  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  const svg = match ? match[0] : '';
  if (!svg) return '';
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/href\s*=\s*["']https?:[^"']*["']/gi, '')
    .replace(/xlink:href\s*=\s*["']https?:[^"']*["']/gi, '');
}

export function sanitizeGeneratedHtml(raw: string): string {
  return sanitizeHtml(raw, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      'html', 'head', 'body', 'style', 'header', 'nav', 'main', 'section', 'article', 'aside', 'footer',
      'h1', 'h2', 'h3', 'h4', 'button', 'form', 'input', 'label', 'select', 'option', 'textarea', 'svg', 'path',
      'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'defs', 'linearGradient', 'stop', 'table', 'thead',
      'tbody', 'tr', 'th', 'td', 'meta', 'title',
    ]),
    allowedAttributes: {
      '*': ['class', 'id', 'style', 'aria-label', 'role', 'title', 'placeholder', 'type', 'value', 'name', 'for'],
      meta: ['charset', 'name', 'content'],
      a: ['href', 'target', 'rel'],
      svg: ['viewBox', 'width', 'height', 'fill', 'stroke', 'xmlns'],
      path: ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'],
      circle: ['cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width'],
      rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width'],
      line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width'],
      polygon: ['points', 'fill', 'stroke'],
      linearGradient: ['id', 'x1', 'y1', 'x2', 'y2'],
      stop: ['offset', 'stop-color', 'stop-opacity'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowVulnerableTags: false,
  });
}

export function getArtifactAbsolutePath(storageKey: string): string {
  const resolved = path.resolve(ARTIFACT_ROOT, storageKey);
  if (!resolved.startsWith(ARTIFACT_ROOT + path.sep)) {
    throw new Error('Invalid artifact storage path.');
  }
  return resolved;
}

export function artifactRowToDTO(row: typeof generatedArtifacts.$inferSelect): SavedArtifactDTO {
  return {
    id: row.id,
    kind: row.kind as ArtifactKind,
    filename: row.filename,
    title: row.title,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    downloadUrl: `/api/artifacts/${row.id}/download`,
    previewUrl: `/api/artifacts/${row.id}/preview`,
    previewText: row.previewText,
    metadata: (row.metadataJson as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function persistArtifact(params: {
  userId: number;
  conversationId?: number | null;
  messageId?: number | null;
  kind: ArtifactKind;
  filename: string;
  title: string;
  mimeType: string;
  bytes: Buffer;
  previewText?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<SavedArtifactDTO> {
  const userDir = path.join(ARTIFACT_ROOT, String(params.userId));
  await fs.mkdir(userDir, { recursive: true });
  const ext = params.kind === 'image' ? (params.mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png') : params.kind;
  const cleanName = safeFilename(params.filename, ext);
  const storageKey = path.join(String(params.userId), `${crypto.randomUUID()}-${cleanName}`);
  const absPath = getArtifactAbsolutePath(storageKey);
  await fs.writeFile(absPath, params.bytes);

  const [row] = await db
    .insert(generatedArtifacts)
    .values({
      userId: params.userId,
      conversationId: params.conversationId && params.conversationId > 0 ? params.conversationId : null,
      messageId: params.messageId && params.messageId > 0 ? params.messageId : null,
      kind: params.kind,
      filename: cleanName,
      title: params.title.slice(0, 160),
      mimeType: params.mimeType,
      fileSize: params.bytes.length,
      storageKey,
      previewText: params.previewText?.slice(0, 4000) ?? null,
      metadataJson: params.metadata ?? null,
    })
    .returning();

  return artifactRowToDTO(row);
}

function parseJsonLoose<T>(text: string): T {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Attempt extracting outermost JSON object
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(raw.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured document output.');
  }
}

// Split mixed Tamil + Latin text into contiguous script runs for clean PDFKit font switching
function splitScriptRuns(text: string): Array<{ text: string; isTamil: boolean }> {
  if (!text) return [];
  const runs: Array<{ text: string; isTamil: boolean }> = [];
  const re = /([\u0B80-\u0BFF]+)|([^\u0B80-\u0BFF]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[1]) {
      runs.push({ text: match[1], isTamil: true });
    } else if (match[2]) {
      runs.push({ text: match[2], isTamil: false });
    }
  }
  return runs;
}

function mimeForFormat(format: ArtifactKind): string {
  switch (format) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'csv':
      return 'text/csv; charset=utf-8';
    case 'json':
      return 'application/json; charset=utf-8';
    case 'md':
      return 'text/markdown; charset=utf-8';
    case 'html':
      return 'text/html; charset=utf-8';
    case 'zip':
      return 'application/zip';
    case 'svg':
      return 'image/svg+xml; charset=utf-8';
    default:
      return 'text/plain; charset=utf-8';
  }
}

// ---------- PDF ENGINE (Tamil + Latin Unicode, Styled Tables, Headers/Footers) ----------
export async function generatePdfBuffer(spec: StructuredDocSpec): Promise<Buffer> {
  const theme = resolveTheme(spec.theme);
  const isLandscape = theme.layout === 'landscape';
  const margin = 48;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      margin,
      size: 'A4',
      layout: isLandscape ? 'landscape' : 'portrait',
      bufferPages: true,
      info: {
        Title: spec.title || 'Document',
        Author: 'Vektor AI',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - margin * 2;
    const bottomLimit = pageHeight - 56;

    // Register bundled Noto fonts for crisp Latin & Tamil Unicode rendering
    const useSerif = theme.fontFamily === 'serif' && fsSync.existsSync(FONT_PATHS.serifRegular);
    if (HAS_LATIN_NOTO) {
      doc.registerFont('LatinReg', useSerif ? FONT_PATHS.serifRegular : FONT_PATHS.latinRegular);
      doc.registerFont('LatinBold', useSerif ? FONT_PATHS.serifBold : FONT_PATHS.latinBold);
    }
    if (HAS_TAMIL_NOTO) {
      const useTamilSerif = theme.fontFamily === 'serif' && fsSync.existsSync(FONT_PATHS.tamilSerifRegular);
      doc.registerFont('TamilReg', useTamilSerif ? FONT_PATHS.tamilSerifRegular : FONT_PATHS.tamilRegular);
      doc.registerFont('TamilBold', useTamilSerif ? FONT_PATHS.tamilSerifBold : FONT_PATHS.tamilBold);
    }

    const pickFont = (isTamil: boolean, bold: boolean): string => {
      if (isTamil && HAS_TAMIL_NOTO) return bold ? 'TamilBold' : 'TamilReg';
      if (HAS_LATIN_NOTO) return bold ? 'LatinBold' : 'LatinReg';
      return bold ? 'Helvetica-Bold' : 'Helvetica';
    };

    const writeMixedText = (
      rawText: string,
      opts: {
        x?: number;
        y?: number;
        width?: number;
        size: number;
        bold?: boolean;
        color: string;
        lineGap?: number;
        align?: 'left' | 'center' | 'right';
      }
    ) => {
      const text = String(rawText ?? '').replace(/\*\*/g, '');
      const runs = splitScriptRuns(text);
      const startX = opts.x ?? margin;
      const w = opts.width ?? contentWidth;
      doc.fontSize(opts.size).fillColor(opts.color);

      if (runs.length <= 1) {
        const isTa = runs[0]?.isTamil ?? false;
        doc.font(pickFont(isTa, Boolean(opts.bold)));
        if (opts.y !== undefined) {
          doc.text(text, startX, opts.y, { width: w, lineGap: opts.lineGap ?? 2.5, align: opts.align ?? 'left' });
        } else {
          doc.text(text, startX, doc.y, { width: w, lineGap: opts.lineGap ?? 2.5, align: opts.align ?? 'left' });
        }
        return;
      }

      if (opts.y !== undefined) doc.y = opts.y;
      doc.x = startX;
      runs.forEach((run, idx) => {
        const isLast = idx === runs.length - 1;
        doc.font(pickFont(run.isTamil, Boolean(opts.bold))).fillColor(opts.color).fontSize(opts.size);
        doc.text(run.text, {
          width: w,
          continued: !isLast,
          lineGap: opts.lineGap ?? 2.5,
          align: opts.align ?? 'left',
        });
      });
    };

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > bottomLimit) {
        doc.addPage();
        doc.y = margin + 12;
      }
    };

    // Cover Header Banner
    const bannerHeight = spec.subtitle ? 92 : 68;
    doc.save();
    doc.rect(0, 0, pageWidth, bannerHeight).fill(theme.headerBgHex);
    doc.rect(0, bannerHeight, pageWidth, 4).fill(theme.accentHex);
    doc.restore();

    writeMixedText(spec.title || 'Document', {
      x: margin,
      y: 22,
      width: contentWidth,
      size: 20,
      bold: true,
      color: '#FFFFFF',
      lineGap: 2,
    });
    if (spec.subtitle) {
      writeMixedText(spec.subtitle, {
        x: margin,
        y: Math.min(doc.y + 4, bannerHeight - 24),
        width: contentWidth,
        size: 10.5,
        bold: false,
        color: '#CBD5E1',
        lineGap: 1,
      });
    }

    doc.y = bannerHeight + 24;

    for (const section of spec.sections || []) {
      ensureSpace(64);
      // Accent bar + Heading
      const headingY = doc.y;
      doc.save();
      doc.rect(margin, headingY + 2, 4, 16).fill(theme.accentHex);
      doc.restore();
      writeMixedText(section.heading || 'Section', {
        x: margin + 12,
        y: headingY,
        width: contentWidth - 12,
        size: 13.5,
        bold: true,
        color: '#0F172A',
        lineGap: 2,
      });
      doc.moveDown(0.35);

      for (const p of section.paragraphs || []) {
        if (!p?.trim()) continue;
        ensureSpace(32);
        writeMixedText(p, {
          x: margin,
          width: contentWidth,
          size: 10.2,
          color: '#334155',
          lineGap: 3,
        });
        doc.moveDown(0.45);
      }

      for (const b of section.bullets || []) {
        if (!b?.trim()) continue;
        ensureSpace(22);
        const bulletY = doc.y;
        doc.save();
        doc.circle(margin + 6, bulletY + 5.5, 2.2).fill(theme.accentHex);
        doc.restore();
        writeMixedText(b, {
          x: margin + 16,
          y: bulletY,
          width: contentWidth - 16,
          size: 10,
          color: '#334155',
          lineGap: 2.5,
        });
        doc.moveDown(0.25);
      }

      if (section.table && section.table.headers?.length) {
        doc.moveDown(0.35);
        const headers = section.table.headers.map((h) => String(h ?? ''));
        const rows = section.table.rows || [];
        const colCount = headers.length;
        const colWidth = contentWidth / colCount;
        const rowPadX = 6;
        const rowPadY = 6;
        const minRowH = 22;

        const measureRowHeight = (cells: string[], isHeader: boolean) => {
          let maxH = minRowH;
          for (let ci = 0; ci < colCount; ci++) {
            const val = String(cells[ci] ?? '');
            const isTa = /[\u0B80-\u0BFF]/.test(val);
            doc.font(pickFont(isTa, isHeader)).fontSize(isHeader ? 9 : 8.8);
            const h = doc.heightOfString(val || ' ', { width: Math.max(20, colWidth - rowPadX * 2) });
            if (h + rowPadY * 2 > maxH) maxH = h + rowPadY * 2;
          }
          return Math.min(maxH, 160);
        };

        const drawTableHeader = () => {
          const hh = measureRowHeight(headers, true);
          ensureSpace(hh + 24);
          const y0 = doc.y;
          doc.save();
          doc.rect(margin, y0, contentWidth, hh).fill(theme.headerBgHex);
          doc.restore();
          headers.forEach((h, ci) => {
            writeMixedText(h, {
              x: margin + ci * colWidth + rowPadX,
              y: y0 + rowPadY,
              width: Math.max(20, colWidth - rowPadX * 2),
              size: 8.8,
              bold: true,
              color: '#FFFFFF',
              lineGap: 1.5,
            });
          });
          doc.y = y0 + hh;
        };

        drawTableHeader();
        rows.forEach((r, ri) => {
          const cells = headers.map((_, ci) => String(r[ci] ?? ''));
          const rh = measureRowHeight(cells, false);
          if (doc.y + rh > bottomLimit) {
            doc.addPage();
            doc.y = margin + 12;
            drawTableHeader();
          }
          const y0 = doc.y;
          doc.save();
          doc.rect(margin, y0, contentWidth, rh).fill(ri % 2 === 1 ? '#F1F5F9' : '#FFFFFF');
          doc.rect(margin, y0, contentWidth, rh).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
          doc.restore();
          cells.forEach((val, ci) => {
            writeMixedText(val, {
              x: margin + ci * colWidth + rowPadX,
              y: y0 + rowPadY,
              width: Math.max(20, colWidth - rowPadX * 2),
              size: 8.6,
              color: '#1E293B',
              lineGap: 1.5,
            });
          });
          doc.y = y0 + rh;
        });
        doc.moveDown(0.5);
      }

      doc.moveDown(0.65);
    }

    // Headers & Page Numbers on all buffered pages
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (i > 0) {
        doc.save();
        doc.moveTo(margin, 28).lineTo(pageWidth - margin, 28).strokeColor('#E2E8F0').lineWidth(0.6).stroke();
        doc.restore();
        const headerIsTa = /[\u0B80-\u0BFF]/.test(spec.title || '');
        doc.font(pickFont(headerIsTa, false)).fontSize(7.5).fillColor('#64748B');
        doc.text((spec.title || 'Document').slice(0, 70), margin, 14, { width: contentWidth, align: 'right' });
      }
      doc.save();
      doc.moveTo(margin, pageHeight - 36).lineTo(pageWidth - margin, pageHeight - 36).strokeColor('#E2E8F0').lineWidth(0.6).stroke();
      doc.restore();
      doc.font(pickFont(false, false)).fontSize(8).fillColor('#64748B');
      doc.text(
        `Generated by Vektor AI  ·  Page ${i + 1} of ${range.count}`,
        margin,
        pageHeight - 28,
        { align: 'center', width: contentWidth }
      );
    }

    doc.end();
  });
}

// ---------- WORD (.docx) ENGINE ----------
export async function generateDocxBuffer(spec: StructuredDocSpec): Promise<Buffer> {
  const theme = resolveTheme(spec.theme);
  const accent = theme.accentHex.replace('#', '');
  const headerBg = theme.headerBgHex.replace('#', '');
  const fontName = theme.fontFamily === 'serif' ? 'Georgia' : 'Noto Sans';

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      children: [
        new TextRun({
          text: spec.title || 'Document',
          bold: true,
          size: 44,
          color: headerBg,
          font: fontName,
        }),
      ],
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 18, color: accent, space: 8 },
      },
    }),
  ];

  if (spec.subtitle) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: spec.subtitle, italics: true, color: '475569', size: 22, font: fontName }),
        ],
        spacing: { before: 80, after: 280 },
      })
    );
  }

  for (const section of spec.sections || []) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: section.heading || 'Section',
            bold: true,
            size: 28,
            color: accent,
            font: fontName,
          }),
        ],
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 260, after: 100 },
      })
    );
    for (const p of section.paragraphs || []) {
      if (!p?.trim()) continue;
      children.push(
        new Paragraph({
          children: [new TextRun({ text: p.replace(/\*\*/g, ''), size: 21, color: '1E293B', font: fontName })],
          spacing: { after: 120, line: 300 },
        })
      );
    }
    for (const b of section.bullets || []) {
      if (!b?.trim()) continue;
      children.push(
        new Paragraph({
          children: [new TextRun({ text: b.replace(/\*\*/g, ''), size: 21, color: '1E293B', font: fontName })],
          bullet: { level: 0 },
          spacing: { after: 70 },
        })
      );
    }
    if (section.table && section.table.headers?.length) {
      const tableRows = [
        new TableRow({
          tableHeader: true,
          children: section.table.headers.map(
            (h) =>
              new TableCell({
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: headerBg },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: String(h ?? ''), bold: true, color: 'FFFFFF', size: 20, font: fontName })],
                  }),
                ],
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
              })
          ),
        }),
        ...(section.table.rows || []).map(
          (r, ri) =>
            new TableRow({
              children: section.table!.headers.map(
                (_, ci) =>
                  new TableCell({
                    shading: ri % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' } : undefined,
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: String(r[ci] ?? ''), size: 19, color: '1E293B', font: fontName }),
                        ],
                      }),
                    ],
                    margins: { top: 70, bottom: 70, left: 100, right: 100 },
                  })
              ),
            })
        ),
      ];
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tableRows,
        })
      );
      children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
    }
  }

  const docx = new Document({
    title: spec.title || 'Document',
    creator: 'Vektor AI',
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation:
                theme.layout === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: (spec.title || 'Vektor AI Document').slice(0, 70),
                    size: 16,
                    color: '64748B',
                    font: fontName,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Generated by Vektor AI · Page ', size: 16, color: '64748B', font: fontName }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '64748B', font: fontName }),
                  new TextRun({ text: ' of ', size: 16, color: '64748B', font: fontName }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '64748B', font: fontName }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(docx);
}

// ---------- EXCEL (.xlsx) ENGINE VIA EXCELJS ----------
export async function generateXlsxBuffer(spec: StructuredSheetSpec): Promise<Buffer> {
  const theme = resolveTheme(spec.theme);
  const headerFillHex = `FF${theme.headerBgHex.replace('#', '')}`;
  const accentFillHex = `FF${theme.accentHex.replace('#', '')}`;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Vektor AI';
  wb.created = new Date();

  for (const sh of spec.sheets || []) {
    const safeName = (sh.name || 'Sheet1').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet1';
    const ws = wb.addWorksheet(safeName, {
      views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { orientation: theme.layout === 'landscape' ? 'landscape' : 'portrait', fitToPage: true },
    });

    const headers = sh.headers || [];
    const colCount = Math.max(1, headers.length);

    // Title Banner Row
    const titleRow = ws.addRow([spec.title || safeName]);
    titleRow.height = 28;
    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = titleRow.getCell(1);
    titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFillHex } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    // Spacer accent row
    const spacer = ws.addRow([]);
    spacer.height = 5;
    for (let c = 1; c <= colCount; c++) {
      spacer.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentFillHex } };
    }

    // Header row
    const headerRow = ws.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: accentFillHex } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    if (headers.length > 0) {
      ws.autoFilter = {
        from: { row: 3, column: 1 },
        to: { row: 3, column: colCount },
      };
    }

    // Data rows with zebra striping & safe values
    (sh.rows || []).forEach((r, ri) => {
      const normalized = headers.map((_, ci) => {
        const val = r[ci];
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        const str = String(val ?? '');
        // Prevent CSV/Excel formula injection unless safe numeric literal
        return /^[=+\-@\t\r]/.test(str) && Number.isNaN(Number(str)) ? `'${str}` : str;
      });
      const dataRow = ws.addRow(normalized);
      const isTotal =
        String(normalized[0] ?? '')
          .toLowerCase()
          .match(/^(total|sum|average|avg|overall|grand\s+total)\b/) !== null;
      dataRow.height = 20;
      dataRow.eachCell((cell) => {
        cell.font = {
          size: 10.5,
          bold: isTotal,
          color: { argb: isTotal ? 'FF0F172A' : 'FF1E293B' },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isTotal ? 'FFE2E8F0' : ri % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
        };
        cell.border = {
          top: { style: isTotal ? 'medium' : 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: isTotal ? 'double' : 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
        if (typeof cell.value === 'number') {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
        }
      });
    });

    // Auto column widths
    for (let ci = 0; ci < colCount; ci++) {
      const maxLen = Math.max(
        String(headers[ci] ?? '').length,
        ...(sh.rows || []).map((r) => String(r[ci] ?? '').length)
      );
      ws.getColumn(ci + 1).width = Math.min(44, Math.max(13, maxLen + 4));
    }
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

// ---------- POWERPOINT (.pptx) ENGINE ----------
export async function generatePptxBuffer(spec: StructuredDeckSpec): Promise<Buffer> {
  const theme = resolveTheme(spec.theme);
  const accent = theme.accentHex.replace('#', '');
  const darkBg = theme.headerBgHex.replace('#', '');
  const isDarkSlides = theme.slideStyle === 'dark';
  const fontFace = theme.fontFamily === 'serif' ? 'Georgia' : 'Noto Sans';

  const PptxCtor = (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS;
  const pptx = new PptxCtor();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'Vektor AI';
  pptx.title = spec.title || 'Presentation';

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: darkBg };
  cover.addShape(pptx.ShapeType.rect, { x: 0.7, y: 1.55, w: 1.4, h: 0.08, fill: { color: accent } });
  cover.addText(spec.title || 'Presentation', {
    x: 0.7,
    y: 1.85,
    w: 8.6,
    h: 1.5,
    fontSize: 34,
    bold: true,
    color: 'F8FAFC',
    fontFace,
  });
  if (spec.subtitle) {
    cover.addText(spec.subtitle, {
      x: 0.7,
      y: 3.45,
      w: 8.6,
      h: 0.8,
      fontSize: 16,
      color: 'CBD5E1',
      fontFace,
    });
  }
  cover.addText('Generated by Vektor AI', {
    x: 0.7,
    y: 4.95,
    w: 5,
    h: 0.3,
    fontSize: 10,
    color: '94A3B8',
    fontFace,
  });

  const slides = (spec.slides || []).slice(0, 18);
  const totalSlides = slides.length + 1;

  slides.forEach((slideSpec, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: isDarkSlides ? '111827' : 'F8FAFC' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.12, fill: { color: accent } });
    slide.addText(slideSpec.title || `Slide ${idx + 2}`, {
      x: 0.65,
      y: 0.42,
      w: 8.7,
      h: 0.65,
      fontSize: 23,
      bold: true,
      color: isDarkSlides ? 'F8FAFC' : '0F172A',
      fontFace,
    });
    const bulletItems = (slideSpec.bullets || []).map((b) => ({
      text: b,
      options: {
        bullet: true,
        breakLine: true,
        fontSize: 14.5,
        color: isDarkSlides ? 'E2E8F0' : '334155',
        paraSpaceAfter: 9,
        fontFace,
      },
    }));
    const hasTable = Boolean(slideSpec.table?.headers?.length);
    if (bulletItems.length > 0) {
      slide.addText(bulletItems, {
        x: 0.65,
        y: 1.25,
        w: 8.7,
        h: hasTable ? 1.8 : 3.7,
        valign: 'top',
      });
    }
    if (hasTable && slideSpec.table) {
      const tableData = [
        slideSpec.table.headers.map((h) => ({
          text: String(h ?? ''),
          options: { bold: true, color: 'FFFFFF', fill: { color: darkBg }, fontSize: 11, fontFace },
        })),
        ...(slideSpec.table.rows || []).slice(0, 6).map((r) =>
          slideSpec.table!.headers.map((_, ci) => ({
            text: String(r[ci] ?? ''),
            options: {
              color: isDarkSlides ? 'E2E8F0' : '1E293B',
              fill: { color: isDarkSlides ? '1F2937' : 'FFFFFF' },
              fontSize: 10.5,
              fontFace,
            },
          }))
        ),
      ];
      slide.addTable(tableData as never, {
        x: 0.65,
        y: bulletItems.length > 0 ? 3.1 : 1.35,
        w: 8.7,
        border: { color: 'CBD5E1', pt: 0.5 },
      });
    }
    // Slide footer
    slide.addText(`${spec.title || 'Presentation'}  ·  ${idx + 2} / ${totalSlides}`, {
      x: 0.65,
      y: 5.18,
      w: 8.7,
      h: 0.25,
      fontSize: 9,
      color: isDarkSlides ? '94A3B8' : '64748B',
      align: 'right',
      fontFace,
    });
    if (slideSpec.note) {
      slide.addNotes(slideSpec.note);
    }
  });

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
}

// ---------- ZIP ENGINE ----------
export async function generateZipBuffer(files: Array<{ name: string; content: string | Buffer }>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pkg = archiverPkg as unknown as {
      ZipArchive?: new (opts: { zlib: { level: number } }) => archiverPkg.Archiver;
      default?: ((fmt: string, opts: { zlib: { level: number } }) => archiverPkg.Archiver) & {
        ZipArchive?: new (opts: { zlib: { level: number } }) => archiverPkg.Archiver;
      };
    };
    const ZipCtor = pkg.ZipArchive ?? pkg.default?.ZipArchive;
    const archive: archiverPkg.Archiver = ZipCtor
      ? new ZipCtor({ zlib: { level: 9 } })
      : typeof pkg.default === 'function'
        ? pkg.default('zip', { zlib: { level: 9 } })
        : (archiverPkg as unknown as (fmt: string, opts: { zlib: { level: number } }) => archiverPkg.Archiver)(
            'zip',
            { zlib: { level: 9 } }
          );
    const chunks: Buffer[] = [];
    archive.on('data', (c: Buffer) => chunks.push(c));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
    for (const f of files) {
      archive.append(f.content, { name: safeFilename(f.name, path.extname(f.name).replace('.', '') || 'txt') });
    }
    archive.finalize().catch(reject);
  });
}

// ---------- SPEC CONVERSION HELPERS (LOSSLESS) ----------
function docSpecToMarkdown(spec: StructuredDocSpec): string {
  const parts: string[] = [`# ${spec.title || 'Document'}`];
  if (spec.subtitle) parts.push(`*${spec.subtitle}*`);
  for (const s of spec.sections || []) {
    parts.push(`\n## ${s.heading}`);
    for (const p of s.paragraphs || []) parts.push(p);
    for (const b of s.bullets || []) parts.push(`- ${b}`);
    if (s.table?.headers?.length) {
      parts.push(`\n| ${s.table.headers.join(' | ')} |`);
      parts.push(`| ${s.table.headers.map(() => '---').join(' | ')} |`);
      for (const r of s.table.rows || []) {
        parts.push(`| ${s.table.headers.map((_, ci) => String(r[ci] ?? '')).join(' | ')} |`);
      }
    }
  }
  return parts.join('\n\n').trim();
}

function docSpecToHtml(spec: StructuredDocSpec): string {
  const theme = resolveTheme(spec.theme);
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const sectionsHtml = (spec.sections || [])
    .map((s) => {
      const pHtml = (s.paragraphs || []).map((p) => `<p>${esc(p)}</p>`).join('');
      const bHtml = s.bullets?.length
        ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`
        : '';
      const tHtml = s.table?.headers?.length
        ? `<table><thead><tr>${s.table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${(
            s.table.rows || []
          )
            .map((r) => `<tr>${s.table!.headers.map((_, ci) => `<td>${esc(String(r[ci] ?? ''))}</td>`).join('')}</tr>`)
            .join('')}</tbody></table>`
        : '';
      return `<section><h2>${esc(s.heading)}</h2>${pHtml}${bHtml}${tHtml}</section>`;
    })
    .join('\n');

  return sanitizeGeneratedHtml(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(spec.title)}</title>
<style>
  body { font-family: 'Noto Sans', 'Noto Sans Tamil', system-ui, sans-serif; color: #1e293b; background: #f8fafc; margin: 0; padding: 0; line-height: 1.65; }
  header { background: ${theme.headerBgHex}; color: #fff; padding: 36px 40px; border-bottom: 4px solid ${theme.accentHex}; }
  header h1 { margin: 0; font-size: 28px; }
  header p { margin: 8px 0 0; color: #cbd5e1; font-size: 14px; }
  main { max-width: 860px; margin: 28px auto; background: #fff; padding: 32px 38px; border-radius: 12px; box-shadow: 0 2px 12px rgba(15,23,42,.06); }
  h2 { color: ${theme.accentHex}; border-left: 4px solid ${theme.accentHex}; padding-left: 10px; margin-top: 28px; font-size: 19px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
  th { background: ${theme.headerBgHex}; color: #fff; text-align: left; padding: 10px; }
  td { border: 1px solid #e2e8f0; padding: 8px 10px; }
  tr:nth-child(even) td { background: #f8fafc; }
  footer { text-align: center; color: #64748b; font-size: 12px; padding: 20px; }
</style>
</head>
<body>
<header><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<p>${esc(spec.subtitle)}</p>` : ''}</header>
<main>${sectionsHtml}</main>
<footer>Generated by Vektor AI</footer>
</body>
</html>`);
}

function sheetSpecToCsv(spec: StructuredSheetSpec): string {
  const sh = spec.sheets?.[0];
  if (!sh) return '';
  return [
    (sh.headers || []).map((h) => `"${sanitizeCsvCell(String(h)).replace(/"/g, '""')}"`).join(','),
    ...(sh.rows || []).map((row) =>
      sh.headers
        .map((_, ci) => `"${sanitizeCsvCell(String(row[ci] ?? '')).replace(/"/g, '""')}"`)
        .join(',')
    ),
  ].join('\n');
}

function anySpecToDocSpec(kind: ArtifactKind, spec: unknown, fallbackTitle: string): StructuredDocSpec {
  if (kind === 'pdf' || kind === 'docx') {
    const s = spec as StructuredDocSpec;
    if (s && Array.isArray(s.sections)) return s;
  }
  if (kind === 'xlsx' || kind === 'csv') {
    const s = spec as StructuredSheetSpec;
    return {
      title: s?.title || fallbackTitle,
      subtitle: 'Converted from spreadsheet data',
      theme: s?.theme,
      sections: (s?.sheets || []).map((sh) => ({
        heading: sh.name || 'Data',
        table: {
          headers: (sh.headers || []).map(String),
          rows: (sh.rows || []).map((r) => sh.headers.map((_, ci) => String(r[ci] ?? ''))),
        },
      })),
    };
  }
  if (kind === 'pptx') {
    const s = spec as StructuredDeckSpec;
    return {
      title: s?.title || fallbackTitle,
      subtitle: s?.subtitle,
      theme: s?.theme,
      sections: (s?.slides || []).map((sl) => ({
        heading: sl.title,
        bullets: sl.bullets || [],
        ...(sl.note ? { paragraphs: [`Speaker Note: ${sl.note}`] } : {}),
        ...(sl.table ? { table: sl.table } : {}),
      })),
    };
  }
  const text = typeof spec === 'string' ? spec : JSON.stringify(spec, null, 2);
  return {
    title: fallbackTitle,
    sections: [{ heading: 'Content', paragraphs: text.split(/\n{2,}/).filter(Boolean) }],
  };
}

function anySpecToSheetSpec(kind: ArtifactKind, spec: unknown, fallbackTitle: string): StructuredSheetSpec {
  if (kind === 'xlsx' || kind === 'csv') {
    const s = spec as StructuredSheetSpec;
    if (s && Array.isArray(s.sheets)) return s;
  }
  if (kind === 'pdf' || kind === 'docx') {
    const s = spec as StructuredDocSpec;
    const sheets: StructuredSheetSpec['sheets'] = [];
    for (const sec of s?.sections || []) {
      if (sec.table?.headers?.length) {
        sheets.push({
          name: sec.heading.slice(0, 28) || 'Sheet',
          headers: sec.table.headers,
          rows: sec.table.rows || [],
        });
      }
    }
    if (sheets.length > 0) return { title: s.title || fallbackTitle, sheets, theme: s.theme };
    return {
      title: s?.title || fallbackTitle,
      theme: s?.theme,
      sheets: [
        {
          name: 'Content',
          headers: ['Section', 'Content'],
          rows: (s?.sections || []).map((sec) => [
            sec.heading,
            [...(sec.paragraphs || []), ...(sec.bullets || []).map((b) => `• ${b}`)].join(' | '),
          ]),
        },
      ],
    };
  }
  if (kind === 'pptx') {
    const s = spec as StructuredDeckSpec;
    return {
      title: s?.title || fallbackTitle,
      theme: s?.theme,
      sheets: [
        {
          name: 'Slides',
          headers: ['Slide', 'Title', 'Key Points', 'Speaker Notes'],
          rows: (s?.slides || []).map((sl, i) => [
            i + 1,
            sl.title,
            (sl.bullets || []).join(' | '),
            sl.note || '',
          ]),
        },
      ],
    };
  }
  return {
    title: fallbackTitle,
    sheets: [{ name: 'Sheet1', headers: ['Content'], rows: [[String(spec ?? '')]] }],
  };
}

function anySpecToDeckSpec(kind: ArtifactKind, spec: unknown, fallbackTitle: string): StructuredDeckSpec {
  if (kind === 'pptx') {
    const s = spec as StructuredDeckSpec;
    if (s && Array.isArray(s.slides)) return s;
  }
  const doc = anySpecToDocSpec(kind, spec, fallbackTitle);
  return {
    title: doc.title,
    subtitle: doc.subtitle,
    theme: doc.theme,
    slides: (doc.sections || []).slice(0, 16).map((sec) => ({
      title: sec.heading,
      bullets: [
        ...(sec.bullets || []),
        ...(sec.paragraphs || []).map((p) => p.slice(0, 180)),
      ].slice(0, 6),
      ...(sec.table ? { table: sec.table } : {}),
    })),
  };
}

async function renderSpecToArtifactBytes(
  format: ArtifactKind,
  spec: unknown,
  title: string,
  sourceKind: ArtifactKind = format
): Promise<{
  bytes: Buffer;
  previewText: string;
  normalizedSpec: unknown;
  extraMeta: Record<string, unknown>;
}> {
  if (format === 'pdf' || format === 'docx') {
    const docSpec = anySpecToDocSpec(sourceKind, spec, title);
    docSpec.theme = resolveTheme(docSpec.theme);
    const bytes = format === 'pdf' ? await generatePdfBuffer(docSpec) : await generateDocxBuffer(docSpec);
    const previewText = docSpecToMarkdown(docSpec).slice(0, 3500);
    return {
      bytes,
      previewText,
      normalizedSpec: docSpec,
      extraMeta: { sectionCount: docSpec.sections.length, theme: docSpec.theme },
    };
  }

  if (format === 'xlsx' || format === 'csv') {
    const sheetSpec = anySpecToSheetSpec(sourceKind, spec, title);
    sheetSpec.theme = resolveTheme(sheetSpec.theme);
    if (format === 'csv') {
      const csv = sheetSpecToCsv(sheetSpec);
      return {
        bytes: Buffer.from(csv, 'utf8'),
        previewText: csv.slice(0, 3500),
        normalizedSpec: sheetSpec,
        extraMeta: {
          sheetNames: [sheetSpec.sheets[0]?.name || 'Sheet1'],
          rowCount: sheetSpec.sheets[0]?.rows?.length || 0,
        },
      };
    }
    const bytes = await generateXlsxBuffer(sheetSpec);
    const totalRows = sheetSpec.sheets.reduce((sum, s) => sum + (s.rows?.length || 0), 0);
    const previewLines = [
      (sheetSpec.sheets[0]?.headers || []).join(' | '),
      ...(sheetSpec.sheets[0]?.rows || []).slice(0, 10).map((r) => r.join(' | ')),
    ].join('\n');
    return {
      bytes,
      previewText: previewLines.slice(0, 3500),
      normalizedSpec: sheetSpec,
      extraMeta: { sheetNames: sheetSpec.sheets.map((s) => s.name), rowCount: totalRows, theme: sheetSpec.theme },
    };
  }

  if (format === 'pptx') {
    const deckSpec = anySpecToDeckSpec(sourceKind, spec, title);
    deckSpec.theme = resolveTheme(deckSpec.theme);
    const bytes = await generatePptxBuffer(deckSpec);
    const previewText = deckSpec.slides.map((s, i) => `${i + 1}. ${s.title}`).join('\n');
    return {
      bytes,
      previewText,
      normalizedSpec: deckSpec,
      extraMeta: { slideCount: deckSpec.slides.length + 1, theme: deckSpec.theme },
    };
  }

  if (format === 'html') {
    const html =
      typeof spec === 'string' && /<html|<body|<section/i.test(spec)
        ? sanitizeGeneratedHtml(spec)
        : docSpecToHtml(anySpecToDocSpec(sourceKind, spec, title));
    return {
      bytes: Buffer.from(html, 'utf8'),
      previewText: html.slice(0, 3000),
      normalizedSpec: spec,
      extraMeta: { sandboxed: true },
    };
  }

  if (format === 'json') {
    const jsonText = typeof spec === 'string' ? spec : JSON.stringify(spec, null, 2);
    return {
      bytes: Buffer.from(jsonText, 'utf8'),
      previewText: jsonText.slice(0, 3500),
      normalizedSpec: spec,
      extraMeta: {},
    };
  }

  if (format === 'zip') {
    const zipSpec = spec as { files?: Array<{ name: string; content: string }> };
    let files: Array<{ name: string; content: string | Buffer }> = [];
    if (Array.isArray(zipSpec?.files) && zipSpec.files.length > 0) {
      files = zipSpec.files;
    } else {
      const docSpec = anySpecToDocSpec(sourceKind, spec, title);
      files = [
        { name: `${title || 'document'}.md`, content: docSpecToMarkdown(docSpec) },
        { name: `${title || 'document'}.html`, content: docSpecToHtml(docSpec) },
        { name: `${title || 'document'}.json`, content: JSON.stringify(docSpec, null, 2) },
      ];
    }
    const bytes = await generateZipBuffer(files);
    return {
      bytes,
      previewText: files.map((f) => `• ${f.name}`).join('\n'),
      normalizedSpec: { title, files: files.map((f) => ({ name: f.name, content: typeof f.content === 'string' ? f.content : '[binary]' })) },
      extraMeta: { fileCount: files.length, fileList: files.map((f) => f.name) },
    };
  }

  // md or txt
  const docSpec = anySpecToDocSpec(sourceKind, spec, title);
  const md = docSpecToMarkdown(docSpec);
  const output = format === 'txt' ? md.replace(/[#*`]/g, '') : md;
  return {
    bytes: Buffer.from(output, 'utf8'),
    previewText: output.slice(0, 3500),
    normalizedSpec: docSpec,
    extraMeta: {},
  };
}

// ---------- CONTEXT-AWARE DOCUMENT CREATION ----------
export async function createDocumentArtifactFromPrompt(params: {
  userId: number;
  conversationId?: number | null;
  prompt: string;
  format: ArtifactKind;
  languageGuidance: string;
  model?: string;
  sourceContent?: string | null;
  sourceTopic?: string | null;
  sourceDocumentText?: string | null;
  previousArtifact?: SavedArtifactDTO | null;
  referencedMessageIds?: number[];
  sourceDocumentIds?: number[];
  legacyRequestedExt?: 'doc' | 'xls' | 'ppt' | null;
}): Promise<{ artifact: SavedArtifactDTO; summary: string }> {
  const model = params.model || FAST_MODEL_ID;
  const format = params.format;
  const themeHint = resolveTheme(undefined, params.prompt);

  const contextSection = [
    params.sourceTopic ? `TOPIC / CONTEXT TITLE:\n${params.sourceTopic}` : '',
    params.sourceContent
      ? `PREVIOUS CONVERSATION CONTENT TO USE (convert & format THIS exact information faithfully — do NOT write a guide about how to make a file):\n"""\n${params.sourceContent.slice(0, 12000)}\n"""`
      : '',
    params.sourceDocumentText
      ? `UPLOADED DOCUMENT EXCERPTS:\n"""\n${params.sourceDocumentText.slice(0, 10000)}\n"""`
      : '',
    params.previousArtifact?.metadata?.spec
      ? `PREVIOUS GENERATED ARTIFACT (${params.previousArtifact.filename}):\n${JSON.stringify(params.previousArtifact.metadata.spec).slice(0, 10000)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const taskInstruction = contextSection
    ? `${contextSection}\n\nUSER INSTRUCTION: "${params.prompt}"\nCRITICAL: Preserve ALL substantive facts, explanations, Tamil/English text, tables, and details from the provided context above while applying the user's instruction.`
    : `USER REQUEST: "${params.prompt}"`;

  const prevVersion =
    typeof params.previousArtifact?.metadata?.version === 'number'
      ? params.previousArtifact.metadata.version
      : params.previousArtifact
        ? 1
        : 0;
  const nextVersion = prevVersion + 1;
  const legacyNote =
    params.legacyRequestedExt === 'doc'
      ? ' (Modern `.docx` generated because legacy `.doc` binary format requires proprietary Word tooling.)'
      : params.legacyRequestedExt === 'xls'
        ? ' (Modern `.xlsx` generated because legacy `.xls` binary format is deprecated.)'
        : params.legacyRequestedExt === 'ppt'
          ? ' (Modern `.pptx` generated for full PowerPoint compatibility.)'
          : '';

  if (format === 'xlsx' || format === 'csv') {
    const interaction = await ai.interactions.create({
      model,
      input: `${taskInstruction}\n\nCreate accurate, complete spreadsheet data in ONLY JSON matching:\n{"title":"string","sheets":[{"name":"Sheet1","headers":["col1","col2"],"rows":[["val",123]]}]}\nUse numeric values where appropriate and add a Total/Summary row if relevant. ${params.languageGuidance}`,
      response_format: { type: 'text', mime_type: 'application/json' },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const spec = parseJsonLoose<StructuredSheetSpec>(interaction.output_text ?? '{}');
    if (!spec.sheets?.length) throw new Error('Model returned empty spreadsheet structure.');
    spec.theme = themeHint;

    const rendered = await renderSpecToArtifactBytes(format, spec, spec.title || 'spreadsheet');
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: params.conversationId,
      kind: format,
      filename: spec.title || 'report',
      title: spec.title || (format === 'csv' ? 'CSV Report' : 'Excel Workbook'),
      mimeType: mimeForFormat(format),
      bytes: rendered.bytes,
      previewText: rendered.previewText,
      metadata: {
        ...rendered.extraMeta,
        spec: rendered.normalizedSpec,
        version: nextVersion,
        parentArtifactId: params.previousArtifact?.id ?? null,
        topic: params.sourceTopic || spec.title,
        referencedMessageIds: params.referencedMessageIds ?? [],
        sourceDocumentIds: params.sourceDocumentIds ?? [],
        legacyNote: legacyNote || undefined,
      },
    });
    return {
      artifact,
      summary: `Created **${artifact.filename}**${legacyNote} (${(rendered.extraMeta.rowCount as number) || 0} row(s)). Preview, download, edit, or convert below.`,
    };
  }

  if (format === 'pptx') {
    const interaction = await ai.interactions.create({
      model,
      input: `${taskInstruction}\n\nCreate a crisp, executive PowerPoint presentation in ONLY JSON matching:\n{"title":"string","subtitle":"string","slides":[{"title":"string","bullets":["point 1","point 2","point 3"],"table":{"headers":["..."],"rows":[["..."]]},"note":"speaker note"}]}\nCreate 5 to 10 informative slides (omit "table" unless data benefits from a table). ${params.languageGuidance}`,
      response_format: { type: 'text', mime_type: 'application/json' },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const spec = parseJsonLoose<StructuredDeckSpec>(interaction.output_text ?? '{}');
    if (!spec.slides?.length) throw new Error('Model returned empty presentation outline.');
    spec.theme = themeHint;

    const rendered = await renderSpecToArtifactBytes('pptx', spec, spec.title || 'presentation');
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: params.conversationId,
      kind: 'pptx',
      filename: spec.title || 'presentation',
      title: spec.title || 'Presentation Deck',
      mimeType: mimeForFormat('pptx'),
      bytes: rendered.bytes,
      previewText: rendered.previewText,
      metadata: {
        ...rendered.extraMeta,
        spec: rendered.normalizedSpec,
        version: nextVersion,
        parentArtifactId: params.previousArtifact?.id ?? null,
        topic: params.sourceTopic || spec.title,
        referencedMessageIds: params.referencedMessageIds ?? [],
        sourceDocumentIds: params.sourceDocumentIds ?? [],
        legacyNote: legacyNote || undefined,
      },
    });
    return {
      artifact,
      summary: `Created PowerPoint deck **${artifact.filename}**${legacyNote} (${spec.slides.length + 1} slides including cover). Preview slides, edit, convert, or download below.`,
    };
  }

  if (format === 'pdf' || format === 'docx') {
    const interaction = await ai.interactions.create({
      model,
      input: `${taskInstruction}\n\nCreate a richly structured, complete, well-formatted document in ONLY JSON matching:\n{"title":"string","subtitle":"string","sections":[{"heading":"string","paragraphs":["..."],"bullets":["..."],"table":{"headers":["..."],"rows":[["..."]]}}]}\nOmit "table" unless tabular data improves clarity. Preserve Tamil Unicode faithfully when Tamil is requested or present in context. ${params.languageGuidance}`,
      response_format: { type: 'text', mime_type: 'application/json' },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const spec = parseJsonLoose<StructuredDocSpec>(interaction.output_text ?? '{}');
    if (!spec.sections?.length) throw new Error('Model returned empty document sections.');
    spec.theme = themeHint;

    const rendered = await renderSpecToArtifactBytes(format, spec, spec.title || 'document');
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: params.conversationId,
      kind: format,
      filename: spec.title || 'document',
      title: spec.title || (format === 'pdf' ? 'PDF Document' : 'Word Document'),
      mimeType: mimeForFormat(format),
      bytes: rendered.bytes,
      previewText: rendered.previewText,
      metadata: {
        ...rendered.extraMeta,
        spec: rendered.normalizedSpec,
        version: nextVersion,
        parentArtifactId: params.previousArtifact?.id ?? null,
        topic: params.sourceTopic || spec.title,
        referencedMessageIds: params.referencedMessageIds ?? [],
        sourceDocumentIds: params.sourceDocumentIds ?? [],
        legacyNote: legacyNote || undefined,
      },
    });
    return {
      artifact,
      summary: `Created real **${format.toUpperCase()}** file **${artifact.filename}**${legacyNote} (${spec.sections.length} section(s)). Preview, download, edit, print, or convert below.`,
    };
  }

  if (format === 'zip') {
    const interaction = await ai.interactions.create({
      model,
      input: `${taskInstruction}\n\nCreate a bundle of useful files in ONLY JSON matching: {"title":"string","files":[{"name":"README.md","content":"..."}]}. Include 2 to 5 complete files.`,
      response_format: { type: 'text', mime_type: 'application/json' },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const spec = parseJsonLoose<{ title: string; files: Array<{ name: string; content: string }> }>(
      interaction.output_text ?? '{}'
    );
    if (!spec.files?.length) throw new Error('Model returned no files for ZIP bundle.');
    const rendered = await renderSpecToArtifactBytes('zip', spec, spec.title || 'bundle');
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: params.conversationId,
      kind: 'zip',
      filename: spec.title || 'bundle',
      title: spec.title || 'ZIP Archive',
      mimeType: mimeForFormat('zip'),
      bytes: rendered.bytes,
      previewText: rendered.previewText,
      metadata: {
        ...rendered.extraMeta,
        spec: rendered.normalizedSpec,
        version: nextVersion,
        parentArtifactId: params.previousArtifact?.id ?? null,
        topic: params.sourceTopic || spec.title,
      },
    });
    return {
      artifact,
      summary: `Created **${artifact.filename}** containing ${spec.files.length} file(s). Click Download below to save.`,
    };
  }

  if (format === 'html') {
    const interaction = await ai.interactions.create({
      model,
      input: `${taskInstruction}\n\nCreate a clean, responsive, self-contained HTML page with inline <style>. Do NOT include external scripts or JS execution. Return ONLY the HTML. ${params.languageGuidance}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const rawHtml = (interaction.output_text ?? '').replace(/^```html\s*/i, '').replace(/```$/i, '').trim();
    const safe = sanitizeGeneratedHtml(rawHtml);
    const bytes = Buffer.from(safe, 'utf8');
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: params.conversationId,
      kind: 'html',
      filename: params.sourceTopic || 'preview_page',
      title: params.sourceTopic?.slice(0, 80) || 'HTML Document',
      mimeType: mimeForFormat('html'),
      bytes,
      previewText: safe.slice(0, 2500),
      metadata: { sandboxed: true, version: nextVersion, parentArtifactId: params.previousArtifact?.id ?? null },
    });
    return {
      artifact,
      summary: `Created sanitized HTML file **${artifact.filename}**. Preview live or download below.`,
    };
  }

  // txt, md, json
  const interaction = await ai.interactions.create({
    model,
    input:
      format === 'json'
        ? `${taskInstruction}\n\nReturn ONLY valid JSON preserving all relevant data.`
        : `${taskInstruction}\n\nGenerate clean ${format === 'md' ? 'Markdown' : 'plain text'} file content. ${params.languageGuidance}`,
    ...(format === 'json' ? { response_format: { type: 'text', mime_type: 'application/json' } } : {}),
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });
  const text = (interaction.output_text ?? '').trim();
  const bytes = Buffer.from(text, 'utf8');
  const artifact = await persistArtifact({
    userId: params.userId,
    conversationId: params.conversationId,
    kind: format,
    filename: params.sourceTopic ? params.sourceTopic.slice(0, 40) : `vektor_${format}_export`,
    title: params.sourceTopic?.slice(0, 80) || `${format.toUpperCase()} File`,
    mimeType: mimeForFormat(format),
    bytes,
    previewText: text.slice(0, 3500),
    metadata: {
      version: nextVersion,
      parentArtifactId: params.previousArtifact?.id ?? null,
      spec: format === 'json' ? parseJsonLoose(text) : text,
      topic: params.sourceTopic || undefined,
    },
  });
  return {
    artifact,
    summary: `Created **${artifact.filename}**. Preview, edit, convert, or download below.`,
  };
}

// ---------- DIRECT FORMAT CONVERSION (ZERO DATA LOSS) ----------
export async function convertExistingArtifact(params: {
  userId: number;
  artifactId: number;
  targetFormat: ArtifactKind;
}): Promise<{ artifact: SavedArtifactDTO; summary: string }> {
  const [sourceRow] = await db
    .select()
    .from(generatedArtifacts)
    .where(and(eq(generatedArtifacts.id, params.artifactId), eq(generatedArtifacts.userId, params.userId)))
    .limit(1);

  if (!sourceRow) {
    throw new Error('Source artifact not found.');
  }
  const sourceKind = sourceRow.kind as ArtifactKind;
  const meta = (sourceRow.metadataJson as Record<string, unknown> | null) ?? {};
  let sourceSpec: unknown = meta.spec;
  if (!sourceSpec) {
    // Fallback to previewText or raw text file bytes for older artifacts
    try {
      const absPath = getArtifactAbsolutePath(sourceRow.storageKey);
      const rawBytes = await fs.readFile(absPath);
      if (['txt', 'md', 'json', 'csv', 'html'].includes(sourceKind)) {
        sourceSpec = rawBytes.toString('utf8');
      } else {
        sourceSpec = sourceRow.previewText || sourceRow.title;
      }
    } catch {
      sourceSpec = sourceRow.previewText || sourceRow.title;
    }
  }

  const baseName = sourceRow.filename.replace(/\.[^.]+$/, '');
  const version = typeof meta.version === 'number' ? meta.version + 1 : 2;
  const rendered = await renderSpecToArtifactBytes(
    params.targetFormat,
    sourceSpec,
    sourceRow.title,
    sourceKind
  );

  const artifact = await persistArtifact({
    userId: params.userId,
    conversationId: sourceRow.conversationId,
    kind: params.targetFormat,
    filename: baseName,
    title: sourceRow.title,
    mimeType: mimeForFormat(params.targetFormat),
    bytes: rendered.bytes,
    previewText: rendered.previewText,
    metadata: {
      ...rendered.extraMeta,
      spec: rendered.normalizedSpec,
      version,
      parentArtifactId: sourceRow.id,
      convertedFrom: sourceKind,
      topic: (meta.topic as string | undefined) || sourceRow.title,
    },
  });

  return {
    artifact,
    summary: `Converted **${sourceRow.filename}** → **${artifact.filename}** preserving all content.`,
  };
}

// ---------- NATURAL LANGUAGE REVISION (VERSIONED) ----------
export async function reviseExistingArtifact(params: {
  userId: number;
  artifactId: number;
  instruction: string;
  targetFormat?: ArtifactKind;
  languageGuidance?: string;
}): Promise<{ artifact: SavedArtifactDTO; summary: string }> {
  const [sourceRow] = await db
    .select()
    .from(generatedArtifacts)
    .where(and(eq(generatedArtifacts.id, params.artifactId), eq(generatedArtifacts.userId, params.userId)))
    .limit(1);

  if (!sourceRow) {
    throw new Error('Source artifact not found.');
  }

  const sourceKind = sourceRow.kind as ArtifactKind;
  const targetFormat = params.targetFormat || sourceKind;
  const meta = (sourceRow.metadataJson as Record<string, unknown> | null) ?? {};
  const existingSpec = meta.spec ?? sourceRow.previewText ?? sourceRow.title;
  const prevVersion = typeof meta.version === 'number' ? meta.version : 1;
  const nextVersion = prevVersion + 1;
  const mergedTheme = resolveTheme(meta.theme as DocumentTheme | undefined, params.instruction);

  // If instruction is purely a design/color/font/layout change and we have structured spec, update instantaneously!
  const pureStyleChange =
    targetFormat === sourceKind &&
    /\b(change\s+(?:the\s+)?(?:design|color|colour|theme|font|layout)|make\s+it\s+(?:blue|cyan|teal|green|emerald|pink|rose|orange|amber|red|minimal|dark|light|landscape|portrait))\b/i.test(
      params.instruction
    ) &&
    !/\b(add|remove|delete|translate|expand|more\s+detail|column|row|slide|section|table)\b/i.test(
      params.instruction
    ) &&
    existingSpec &&
    typeof existingSpec === 'object';

  if (pureStyleChange) {
    const updatedSpec = { ...(existingSpec as Record<string, unknown>), theme: mergedTheme };
    const rendered = await renderSpecToArtifactBytes(targetFormat, updatedSpec, sourceRow.title, sourceKind);
    const artifact = await persistArtifact({
      userId: params.userId,
      conversationId: sourceRow.conversationId,
      kind: targetFormat,
      filename: sourceRow.filename.replace(/\.[^.]+$/, ''),
      title: sourceRow.title,
      mimeType: mimeForFormat(targetFormat),
      bytes: rendered.bytes,
      previewText: rendered.previewText,
      metadata: {
        ...rendered.extraMeta,
        spec: rendered.normalizedSpec,
        version: nextVersion,
        parentArtifactId: sourceRow.id,
        revisionNote: params.instruction.slice(0, 200),
        topic: (meta.topic as string | undefined) || sourceRow.title,
      },
    });
    return {
      artifact,
      summary: `Updated design for **${artifact.filename}** (**v${nextVersion}**). All original content preserved.`,
    };
  }

  const schemaHint =
    targetFormat === 'xlsx' || targetFormat === 'csv'
      ? '{"title":"string","sheets":[{"name":"Sheet1","headers":["col1","col2"],"rows":[["val",123]]}]}'
      : targetFormat === 'pptx'
        ? '{"title":"string","subtitle":"string","slides":[{"title":"string","bullets":["..."],"table":{"headers":["..."],"rows":[["..."]]},"note":"..."}]}'
        : targetFormat === 'zip'
          ? '{"title":"string","files":[{"name":"README.md","content":"..."}]}'
          : '{"title":"string","subtitle":"string","sections":[{"heading":"string","paragraphs":["..."],"bullets":["..."],"table":{"headers":["..."],"rows":[["..."]]}}]}';

  const interaction = await ai.interactions.create({
    model: FAST_MODEL_ID,
    input: `EXISTING FILE (${sourceRow.filename}, format: ${sourceKind}, version: ${prevVersion}):\n${JSON.stringify(
      existingSpec
    ).slice(0, 14000)}\n\nMODIFICATION REQUEST: "${params.instruction}"\n\nApply ONLY the requested modification (add details, add/remove columns or sections, translate, reorder, expand, etc.) while preserving ALL existing content that was not asked to change.\nReturn ONLY valid JSON matching:\n${schemaHint}\n${params.languageGuidance || ''}`,
    response_format: { type: 'text', mime_type: 'application/json' },
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  const revisedSpec = parseJsonLoose<Record<string, unknown>>(interaction.output_text ?? '{}');
  if (targetFormat !== 'zip') {
    revisedSpec.theme = mergedTheme;
  }
  const title = typeof revisedSpec.title === 'string' && revisedSpec.title.trim() ? revisedSpec.title : sourceRow.title;

  const rendered = await renderSpecToArtifactBytes(targetFormat, revisedSpec, title, targetFormat);
  const artifact = await persistArtifact({
    userId: params.userId,
    conversationId: sourceRow.conversationId,
    kind: targetFormat,
    filename: sourceRow.filename.replace(/\.[^.]+$/, ''),
    title,
    mimeType: mimeForFormat(targetFormat),
    bytes: rendered.bytes,
    previewText: rendered.previewText,
    metadata: {
      ...rendered.extraMeta,
      spec: rendered.normalizedSpec,
      version: nextVersion,
      parentArtifactId: sourceRow.id,
      revisionNote: params.instruction.slice(0, 200),
      topic: (meta.topic as string | undefined) || title,
    },
  });

  return {
    artifact,
    summary: `Updated **${artifact.filename}** to **v${nextVersion}** (${params.instruction.slice(0, 80)}). Previous versions remain saved in history.`,
  };
}

export async function getArtifactVersionHistory(userId: number, artifactId: number): Promise<SavedArtifactDTO[]> {
  const [current] = await db
    .select()
    .from(generatedArtifacts)
    .where(and(eq(generatedArtifacts.id, artifactId), eq(generatedArtifacts.userId, userId)))
    .limit(1);
  if (!current) return [];

  const convRows = current.conversationId
    ? await db
        .select()
        .from(generatedArtifacts)
        .where(
          and(
            eq(generatedArtifacts.userId, userId),
            eq(generatedArtifacts.conversationId, current.conversationId)
          )
        )
        .orderBy(desc(generatedArtifacts.createdAt))
        .limit(40)
    : [current];

  const byId = new Map(convRows.map((r) => [r.id, r]));
  const chain: SavedArtifactDTO[] = [];
  let cursor: typeof generatedArtifacts.$inferSelect | undefined = current;
  const visited = new Set<number>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.push(artifactRowToDTO(cursor));
    const meta: Record<string, unknown> = (cursor.metadataJson as Record<string, unknown> | null) ?? {};
    const parentId: number | null = typeof meta.parentArtifactId === 'number' ? meta.parentArtifactId : null;
    cursor = parentId !== null ? byId.get(parentId) : undefined;
  }
  return chain;
}

export async function createVectorSvgArtifactFromPrompt(params: {
  userId: number;
  conversationId?: number | null;
  prompt: string;
  kindLabel: 'logo' | 'diagram' | 'illustration';
  model?: string;
}): Promise<{ artifact: SavedArtifactDTO; summary: string }> {
  const interaction = await ai.interactions.create({
    model: params.model || FAST_MODEL_ID,
    input: `Design a crisp, professional, minimalist vector SVG (${params.kindLabel}) for:\n"${params.prompt}"\nRequirements:\n- Single <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"> element.\n- Clean geometric shapes, gradients, modern cyan/indigo/slate palette unless prompt specifies colors.\n- Balanced whitespace, legible typography if text/wordmark requested.\n- NO scripts, NO external URLs, NO foreignObject.\n- Output ONLY the raw <svg>...</svg> markup with no markdown fences or commentary.`,
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });
  const cleanSvg = sanitizeSvgMarkup(interaction.output_text ?? '');
  if (!cleanSvg) {
    throw new Error('Could not generate valid vector SVG markup.');
  }
  const bytes = Buffer.from(cleanSvg, 'utf8');
  const artifact = await persistArtifact({
    userId: params.userId,
    conversationId: params.conversationId,
    kind: 'svg',
    filename: `vektor_${params.kindLabel}`,
    title: `Vector ${params.kindLabel === 'logo' ? 'Logo' : params.kindLabel === 'diagram' ? 'Diagram' : 'Illustration'}`,
    mimeType: 'image/svg+xml; charset=utf-8',
    bytes,
    previewText: null,
    metadata: {
      isVectorAlternative: true,
      svgMarkup: cleanSvg,
      width: 512,
      height: 512,
      note: 'Sanitized vector SVG rendered directly in chat with SVG and PNG export.',
    },
  });
  return {
    artifact,
    summary: `Generated a sanitized **vector SVG ${params.kindLabel}** below (downloadable as **SVG** or **PNG**).`,
  };
}
