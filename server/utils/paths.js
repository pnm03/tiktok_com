import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const MUSIC_DIR = path.join(DATA_DIR, 'music');
export const RENDERED_DIR = path.join(DATA_DIR, 'rendered');
export const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
export const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
export const BUFF_DIR = path.join(DATA_DIR, 'buff-profile');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');
export const DB_PATH = path.join(DATA_DIR, 'studio.db');

export function ensureDataDirs() {
  for (const dir of [
    DATA_DIR,
    UPLOADS_DIR,
    MUSIC_DIR,
    RENDERED_DIR,
    PROFILES_DIR,
    SCREENSHOTS_DIR,
    BUFF_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function safeFilename(originalName = 'file') {
  const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '';
  const base = path
    .basename(originalName, path.extname(originalName))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48) || 'media';
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${base}${ext}`;
}
