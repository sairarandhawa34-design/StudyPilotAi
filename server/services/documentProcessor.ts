import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { db } from '../db.ts';
import {
  embedText,
  extractImageTextViaGeminiVision,
  extractPdfTextViaGeminiVision,
  isModelInCooldown,
} from './aiService.ts';
import type { SupportedFileType } from './fileStorage.ts';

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

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function extractTextFromSlideXml(xml: string): string {
  // Preserve paragraph breaks and line breaks before pulling <a:t> runs
  const withBreaks = xml
    .replace(/<\/a:p>/gi, '\n')
    .replace(/<a:br\s*\/>/gi, '\n')
    .replace(/<a:tab\s*\/>/gi, ' ');
  const parts: string[] = [];
  const regex = /<a:t[^>]*>([\s\S]*?)<\/a:t>|\n/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withBreaks)) !== null) {
    if (match[0] === '\n') {
      parts.push('\n');
    } else if (match[1]) {
      parts.push(decodeXmlEntities(match[1]) + ' ');
    }
  }
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractPagesFromBuffer(
  buffer: Buffer,
  fileType: SupportedFileType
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

  if (fileType === 'pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slideEntries = Object.keys(zip.files)
      .map((name) => {
        const match = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
        return match ? { name, slideNumber: Number(match[1]) } : null;
      })
      .filter((item): item is { name: string; slideNumber: number } => item !== null)
      .sort((a, b) => a.slideNumber - b.slideNumber);

    const slidePages: PageText[] = [];
    for (const entry of slideEntries) {
      const xml = await zip.files[entry.name].async('string');
      const slideText = sanitizeDocumentText(extractTextFromSlideXml(xml));
      if (slideText) {
        slidePages.push({ pageNumber: entry.slideNumber, text: `Slide ${entry.slideNumber}\n${slideText}` });
      }
    }
    return slidePages;
  }

  if (fileType === 'png' || fileType === 'jpg' || fileType === 'webp') {
    const mimeType =
      fileType === 'png' ? 'image/png' : fileType === 'webp' ? 'image/webp' : 'image/jpeg';
    const ocrText = await extractImageTextViaGeminiVision(buffer, mimeType);
    const clean = sanitizeDocumentText(ocrText);
    return clean ? [{ pageNumber: 1, text: clean }] : [];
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
  fileType: SupportedFileType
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

    // Bounded, paced eager embedding (max 15 chunks) so large PDFs (e.g. 150p) never trigger RPM storms.
    // Remaining chunks use hybrid lexical + lazy cached retrieval without blocking document readiness.
    const EAGER_EMBED_LIMIT = Math.min(chunks.length, 15);
    const vectors: Array<number[] | null> = new Array(chunks.length).fill(null);

    for (let idx = 0; idx < EAGER_EMBED_LIMIT; idx++) {
      if (isModelInCooldown('gemini-embedding-2')) break;
      vectors[idx] = await embedText(chunks[idx].content, 'RETRIEVAL_DOCUMENT');
      if (!vectors[idx] || isModelInCooldown('gemini-embedding-2')) break;
      if (idx + 1 < EAGER_EMBED_LIMIT) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const vec = vectors[i];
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
