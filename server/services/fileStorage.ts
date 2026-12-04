import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

function ensureUploadDir(): void {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.pptx', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp']);

export type SupportedFileType = 'pdf' | 'docx' | 'pptx' | 'txt' | 'md' | 'png' | 'jpg' | 'webp';

export function normalizeSupportedFileExt(filename: string): SupportedFileType | null {
  const rawExt = path.extname(filename).toLowerCase().slice(1);
  if (rawExt === 'jpeg') return 'jpg';
  if (['pdf', 'docx', 'pptx', 'txt', 'md', 'png', 'jpg', 'webp'].includes(rawExt)) {
    return rawExt as SupportedFileType;
  }
  return null;
}

export function validateFileSignature(
  buffer: Buffer,
  ext: SupportedFileType
): { valid: boolean; error?: string } {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (ext === 'pdf') {
    const header = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
    if (!header.includes('%PDF-')) {
      return { valid: false, error: 'Invalid PDF file signature. The uploaded file does not appear to be a real PDF.' };
    }
    return { valid: true };
  }
  if (ext === 'docx' || ext === 'pptx') {
    if (
      buffer.length < 4 ||
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      !((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06))
    ) {
      return {
        valid: false,
        error: `Invalid ${ext.toUpperCase()} file signature. Please upload a genuine .${ext} document.`,
      };
    }
    return { valid: true };
  }
  if (ext === 'png') {
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ok = buffer.length >= 8 && pngSig.every((b, idx) => buffer[idx] === b);
    if (!ok) {
      return { valid: false, error: 'Invalid PNG image signature.' };
    }
    return { valid: true };
  }
  if (ext === 'jpg') {
    const ok = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!ok) {
      return { valid: false, error: 'Invalid JPEG/JPG image signature.' };
    }
    return { valid: true };
  }
  if (ext === 'webp') {
    const ok =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!ok) {
      return { valid: false, error: 'Invalid WEBP image signature.' };
    }
    return { valid: true };
  }
  // txt / md sanity: reject binary files containing NUL bytes or PDF/ZIP binary headers
  const sample = buffer.subarray(0, Math.min(4096, buffer.length));
  if (sample.includes(0x00)) {
    return { valid: false, error: 'Binary content is not allowed in plain text (.txt/.md) files.' };
  }
  return { valid: true };
}

export function saveUploadedFile(buffer: Buffer, originalFilename: string): string {
  ensureUploadDir();
  const ext = path.extname(originalFilename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported file extension.');
  }
  const safeName = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, safeName);
  if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return safeName;
}

export function resolveStoredFilePath(storageKey: string | null | undefined): string | null {
  if (!storageKey || !storageKey.trim()) return null;
  const baseName = path.basename(storageKey.trim());
  const resolved = path.resolve(UPLOAD_DIR, baseName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

export function deleteStoredFile(storageKey: string | null | undefined): void {
  const resolved = resolveStoredFilePath(storageKey);
  if (!resolved) return;
  try {
    fs.unlinkSync(resolved);
  } catch (err) {
    console.error('Failed to remove stored file:', err);
  }
}
