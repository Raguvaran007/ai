import mammoth from 'mammoth';
import { ai } from './ai-client.ts';
import { stripHtmlToText } from './security.ts';

export const ALLOWED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.xml',
  '.html',
  '.htm',
  '.pdf',
  '.docx',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.cs',
  '.sql',
  '.java',
  '.php',
  '.c',
  '.cpp',
  '.h',
  '.css',
]);

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export async function extractDocumentText(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const ext = getExtension(filename);

  if (ext === '.docx' || mimeType.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    return (result.value ?? '').trim();
  }

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const base64 = buffer.toString('base64');
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'document', mime_type: 'application/pdf', data: base64 },
        {
          type: 'text',
          text: 'Extract all readable text faithfully from this PDF document, preserving headings and table rows as plain text or markdown tables. Include page markers like [Page 1], [Page 2] where clear. Do not add commentary.',
        },
      ],
      store: false,
    });
    return (interaction.output_text ?? '').trim();
  }

  const raw = buffer.toString('utf-8');
  if (ext === '.html' || ext === '.htm' || mimeType.includes('text/html')) {
    return stripHtmlToText(raw);
  }
  return raw.trim();
}

export interface TextChunk {
  chunkIndex: number;
  content: string;
  pageRef: string;
  tokenEstimate: number;
}

export function splitIntoChunks(text: string, maxChars = 1400, overlap = 180): TextChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks: TextChunk[] = [];
  let cursor = 0;
  let index = 0;
  let currentPage = 'Section 1';

  while (cursor < normalized.length && index < 80) {
    let end = Math.min(cursor + maxChars, normalized.length);
    if (end < normalized.length) {
      const breakPoint = normalized.lastIndexOf('\n', end);
      if (breakPoint > cursor + maxChars * 0.5) {
        end = breakPoint;
      }
    }
    const slice = normalized.slice(cursor, end).trim();
    const pageMatch = slice.match(/\[Page\s+(\d+)\]/i);
    if (pageMatch) {
      currentPage = `Page ${pageMatch[1]}`;
    } else if (!text.includes('[Page')) {
      currentPage = `Section ${index + 1}`;
    }
    if (slice.length > 0) {
      chunks.push({
        chunkIndex: index,
        content: slice,
        pageRef: currentPage,
        tokenEstimate: Math.ceil(slice.length / 4),
      });
      index++;
    }
    if (end >= normalized.length) break;
    cursor = Math.max(end - overlap, cursor + 1);
  }

  return chunks;
}
