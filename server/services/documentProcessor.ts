import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { db } from '../db.ts';
import { embedText, extractPdfTextViaGeminiVision } from './aiService.ts';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /disregard\s+(all\s+)?above\s+(rules|instructions)/gi,
  /you\s+are\s+now\s+(a|an)\s+/gi,
  /system\s*prompt\s*:/gi,
  /<\|im_start\|>/gi,
  /<\|im_end\|>/gi,
];

export function sanitizeDocumentText(raw: string): string {
  let clean = raw.replace(/\u0000/g, '').trim();
  for (const pat of INJECTION_PATTERNS) {
    clean = clean.replace(pat, '[filtered-directive]');
  }
  return clean;
}

export interface PageText {
  pageNumber: number;
  text: string;
}

export async function extractPagesFromBuffer(
  buffer: Buffer,
  fileType: 'pdf' | 'docx' | 'txt' | 'md'
): Promise<PageText[]> {
  if (fileType === 'pdf') {
    const uint8 = new Uint8Array(buffer);
    const pdf = await getDocumentProxy(uint8);
    const result = await extractText(pdf, { mergePages: false });
    const rawPages = Array.isArray(result.text) ? result.text : [String(result.text || '')];
    const extracted = rawPages
      .map((t, idx) => ({ pageNumber: idx + 1, text: sanitizeDocumentText(t) }))
      .filter((p) => p.text.length > 0);

    const totalChars = extracted.reduce((sum, p) => sum + p.text.length, 0);
    if (totalChars >= 20) {
      return extracted;
    }

    // Automatic Gemini multimodal OCR fallback for scanned / image-based PDFs
    if (buffer.length <= 15 * 1024 * 1024) {
      try {
        const visionPages = await extractPdfTextViaGeminiVision(buffer);
        return visionPages
          .map((p) => ({ pageNumber: p.pageNumber, text: sanitizeDocumentText(p.text) }))
          .filter((p) => p.text.length > 0);
      } catch (visionErr) {
        console.warn('[documentProcessor] Gemini PDF vision OCR fallback failed:', visionErr);
      }
    }
    return extracted;
  }

  if (fileType === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    const clean = sanitizeDocumentText(result.value || '');
    return splitPlainTextIntoVirtualPages(clean);
  }

  const clean = sanitizeDocumentText(buffer.toString('utf8'));
  return splitPlainTextIntoVirtualPages(clean);
}

function splitPlainTextIntoVirtualPages(clean: string): PageText[] {
  if (!clean) return [];
  const targetPageLen = 1800;
  const pages: PageText[] = [];
  let cursor = 0;
  let page = 1;
  while (cursor < clean.length) {
    if (clean.length - cursor <= targetPageLen) {
      pages.push({ pageNumber: page, text: clean.slice(cursor).trim() });
      break;
    }
    let breakAt = clean.lastIndexOf('\n', cursor + targetPageLen);
    if (breakAt <= cursor + 400) {
      breakAt = clean.lastIndexOf(' ', cursor + targetPageLen);
    }
    if (breakAt <= cursor + 400) {
      breakAt = cursor + targetPageLen;
    }
    pages.push({ pageNumber: page, text: clean.slice(cursor, breakAt).trim() });
    cursor = breakAt + 1;
    page++;
  }
  return pages.filter((p) => p.text.length > 0);
}

export function splitIntoChunks(pages: PageText[]): Array<{ pageNumber: number; content: string }> {
  const chunks: Array<{ pageNumber: number; content: string }> = [];
  const maxLen = 900;
  const overlap = 140;

  for (const p of pages) {
    const normalized = p.text
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!normalized) continue;
    if (normalized.length <= maxLen) {
      chunks.push({ pageNumber: p.pageNumber, content: normalized });
      continue;
    }

    // Split along sentence/paragraph boundaries where possible, keeping word-safe overlap
    let start = 0;
    while (start < normalized.length) {
      let end = Math.min(normalized.length, start + maxLen);
      if (end < normalized.length) {
        const minAccept = start + Math.floor(maxLen * 0.55);
        const paraBreak = normalized.lastIndexOf('\n\n', end);
        const sentBreak = Math.max(
          normalized.lastIndexOf('. ', end),
          normalized.lastIndexOf('? ', end),
          normalized.lastIndexOf('! ', end)
        );
        const spaceBreak = normalized.lastIndexOf(' ', end);

        if (paraBreak >= minAccept) {
          end = paraBreak + 2;
        } else if (sentBreak >= minAccept) {
          end = sentBreak + 2;
        } else if (spaceBreak >= minAccept) {
          end = spaceBreak + 1;
        }
      }

      const slice = normalized.slice(start, end).trim();
      if (slice) {
        chunks.push({ pageNumber: p.pageNumber, content: slice });
      }
      if (end >= normalized.length) break;

      // Advance start with word-safe overlap
      let nextStart = Math.max(start + 1, end - overlap);
      if (nextStart < normalized.length && normalized[nextStart] !== ' ') {
        const nextSpace = normalized.indexOf(' ', nextStart);
        if (nextSpace !== -1 && nextSpace < end) {
          nextStart = nextSpace + 1;
        }
      }
      start = nextStart;
    }
  }
  return chunks;
}

export async function processUploadedDocument(
  documentId: number,
  buffer: Buffer,
  fileType: 'pdf' | 'docx' | 'txt' | 'md'
): Promise<void> {
  try {
    db.prepare(
      "UPDATE documents SET processing_status = 'processing', error_message = '', updated_at = datetime('now') WHERE id = ?"
    ).run(documentId);

    const pages = await extractPagesFromBuffer(buffer, fileType);
    if (pages.length === 0) {
      db.prepare(
        "UPDATE documents SET processing_status = 'failed', error_message = ?, updated_at = datetime('now') WHERE id = ?"
      ).run('No readable text could be extracted from this file.', documentId);
      return;
    }

    const fullText = pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
    const chunks = splitIntoChunks(pages);

    db.prepare('DELETE FROM document_chunks WHERE document_id = ?').run(documentId);

    const insertChunk = db.prepare(
      'INSERT INTO document_chunks (document_id, chunk_index, page_number, content, token_count, embedding_json) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const EAGER_EMBED_LIMIT = 120;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const vec = i < EAGER_EMBED_LIMIT ? await embedText(ch.content, 'RETRIEVAL_DOCUMENT') : null;
      insertChunk.run(
        documentId,
        i,
        ch.pageNumber,
        ch.content,
        ch.content.split(/\s+/).length,
        vec ? JSON.stringify(vec) : '[]'
      );
    }

    db.prepare(`
      UPDATE documents
      SET processing_status = 'completed',
          error_message = '',
          page_count = ?,
          extracted_text = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(pages.length, fullText, documentId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Document processing failed';
    db.prepare(
      "UPDATE documents SET processing_status = 'failed', error_message = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(msg.slice(0, 400), documentId);
  }
}
