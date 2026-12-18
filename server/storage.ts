import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { HistoryRecord } from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const HISTORY_PATH = path.join(DATA_DIR, 'history.json');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_EXTS = new Set([
  '.wav',
  '.mp3',
  '.ogg',
  '.m4a',
  '.mp4',
  '.webm',
  '.flac',
  '.aac',
  '.opus',
  '.mpeg',
  '.mpga',
  '.3gp',
  '.wma',
]);
const MAX_HISTORY_RECORDS = 100;

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

export function sanitizeExtension(filename: string, mimeType: string): string {
  const ext = path.extname(filename || '').toLowerCase();
  if (ALLOWED_EXTS.has(ext)) return ext;
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('wav')) return '.wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return '.mp3';
  if (lower.includes('ogg') || lower.includes('opus')) return '.ogg';
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return '.m4a';
  if (lower.includes('flac')) return '.flac';
  if (lower.includes('3gpp') || lower.includes('3gp')) return '.3gp';
  return '.wav';
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = path.basename(raw || 'recording.wav').replace(/[^\w.\- ()]/g, '_').trim();
  return base.slice(0, 80) || 'recording.wav';
}

export function saveAudioBuffer(buffer: Buffer, ext: string): { id: string; storedPath: string; storedFilename: string } {
  ensureDirs();
  const id = crypto.randomUUID();
  const safeExt = ALLOWED_EXTS.has(ext.toLowerCase()) ? ext.toLowerCase() : '.wav';
  const storedFilename = `${id}${safeExt}`;
  const storedPath = path.resolve(UPLOADS_DIR, storedFilename);
  if (!storedPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.writeFileSync(storedPath, buffer);
  return { id, storedPath, storedFilename };
}

export function saveNormalizedWav(id: string, wavBuffer: Buffer): void {
  if (!isValidUuid(id)) {
    throw new Error('Invalid storage identifier');
  }
  ensureDirs();
  const wavPath = path.resolve(UPLOADS_DIR, `${id}.wav`);
  if (!wavPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.writeFileSync(wavPath, wavBuffer);
}

export function resolveAudioPath(id: string): { fullPath: string; ext: string } | null {
  if (!isValidUuid(id)) return null;
  ensureDirs();
  const files = fs.readdirSync(UPLOADS_DIR);
  const match = files.find((f) => f === `${id}.wav`) ?? files.find((f) => f.startsWith(`${id}.`));
  if (!match) return null;
  const fullPath = path.resolve(UPLOADS_DIR, match);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) return null;
  if (!fs.existsSync(fullPath)) return null;
  return { fullPath, ext: path.extname(match).toLowerCase() };
}

export function removeAudioFile(id: string): void {
  const resolved = resolveAudioPath(id);
  if (resolved) {
    try {
      fs.unlinkSync(resolved.fullPath);
    } catch {
      // Ignore missing files
    }
  }
}

export function loadHistory(): HistoryRecord[] {
  try {
    ensureDirs();
    if (!fs.existsSync(HISTORY_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(records: HistoryRecord[]): void {
  ensureDirs();
  const tmp = `${HISTORY_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(records), 'utf-8');
  fs.renameSync(tmp, HISTORY_PATH);
}

export function appendHistoryRecord(record: HistoryRecord): HistoryRecord[] {
  const current = loadHistory();
  const updated = [record, ...current];
  while (updated.length > MAX_HISTORY_RECORDS) {
    const removed = updated.pop();
    if (removed) removeAudioFile(removed.id);
  }
  writeHistory(updated);
  return updated;
}

export function getHistoryRecord(id: string): HistoryRecord | null {
  if (!isValidUuid(id)) return null;
  return loadHistory().find((r) => r.id === id) ?? null;
}

export function deleteHistoryRecord(id: string): boolean {
  if (!isValidUuid(id)) return false;
  const current = loadHistory();
  const next = current.filter((r) => r.id !== id);
  if (next.length === current.length) return false;
  removeAudioFile(id);
  writeHistory(next);
  return true;
}

export function clearHistory(): void {
  const current = loadHistory();
  for (const r of current) removeAudioFile(r.id);
  writeHistory([]);
}

function csvSafeCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function exportHistoryToCsv(records: HistoryRecord[]): string {
  const headers = [
    'ID',
    'Timestamp',
    'Filename',
    'Source',
    'Duration (s)',
    'Quality Status',
    'Predicted Category',
    'Calibrated Confidence (%)',
    'Prob Female (%)',
    'Mean Pitch (Hz)',
    'Median Pitch (Hz)',
    'Pitch SD (Hz)',
    'Jitter (%)',
    'Shimmer (%)',
    'HNR (dB)',
    'Spectral Centroid (Hz)',
    'Spectral Rolloff (Hz)',
    'ZCR',
    'SNR (dB)',
  ];

  const rows = records.map((r) => [
    r.id,
    r.createdAt,
    r.filename,
    r.source,
    r.durationSec,
    r.qualityStatus,
    r.predictedGender ?? 'Rejected',
    r.confidence ?? '',
    r.probabilityFemale ?? '',
    r.features.meanPitch,
    r.features.medianPitch,
    r.features.pitchStd,
    r.features.jitterPercent,
    r.features.shimmerPercent,
    r.features.hnrDb,
    r.features.spectralCentroid,
    r.features.spectralRolloff,
    r.features.zcr,
    r.features.snrDb,
  ]);

  return [headers, ...rows].map((row) => row.map(csvSafeCell).join(',')).join('\n');
}

export function extToMime(ext: string): string {
  switch (ext) {
    case '.wav':
      return 'audio/wav';
    case '.mp3':
      return 'audio/mpeg';
    case '.ogg':
    case '.opus':
      return 'audio/ogg';
    case '.webm':
      return 'audio/webm';
    case '.m4a':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.aac':
      return 'audio/aac';
    default:
      return 'application/octet-stream';
  }
}
