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

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);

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
