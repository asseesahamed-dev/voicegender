import type {
  AnalyzeErrorResponse,
  GenderLabel,
  HistoryRecord,
  ModelSummary,
  QualityStatus,
} from '../types.ts';

export class ApiAnalysisError extends Error {
  errorCode?: string;
  record?: HistoryRecord;

  constructor(message: string, errorCode?: string, record?: HistoryRecord) {
    super(message);
    this.name = 'ApiAnalysisError';
    this.errorCode = errorCode;
    this.record = record;
  }
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.ok
        ? 'Received an unexpected non-JSON response from the server.'
        : `Server returned HTTP ${res.status} (${res.statusText || 'error'}). Please retry.`,
    );
  }
}

export async function fetchModelMetrics(): Promise<ModelSummary> {
  const res = await fetch('/api/model/metrics');
  if (!res.ok) throw new Error('Unable to load model metrics.');
  return parseJsonSafe<ModelSummary>(res);
}

export async function retrainModel(): Promise<ModelSummary> {
  const res = await fetch('/api/model/retrain', { method: 'POST' });
  const data = await parseJsonSafe<ModelSummary & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Model retraining failed.');
  return data;
}

export async function addLabeledSample(
  file: File,
  label: GenderLabel,
): Promise<{ added: { id: string; label: GenderLabel; filename: string }; summary: ModelSummary }> {
  const form = new FormData();
  form.append('audio', file, file.name || 'sample.wav');
  form.append('label', label);
  const res = await fetch('/api/model/add-sample', { method: 'POST', body: form });
  const data = await parseJsonSafe<{
    added: { id: string; label: GenderLabel; filename: string };
    summary: ModelSummary;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to add labeled sample.');
  return data;
}

export async function clearCustomSamples(): Promise<ModelSummary> {
  const res = await fetch('/api/model/custom-samples', { method: 'DELETE' });
  const data = await parseJsonSafe<ModelSummary & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to reset dataset.');
  return data;
}

export async function analyzeAudioFile(
  fileOrBlob: File | Blob,
  filename: string,
  source: 'record' | 'upload',
): Promise<HistoryRecord> {
  if (!fileOrBlob || fileOrBlob.size === 0) {
    throw new Error('The audio clip is empty (0 bytes). Please record or select a valid audio file.');
  }
  const form = new FormData();
  form.append('audio', fileOrBlob, filename || (source === 'record' ? 'recording.wav' : 'audio.wav'));
  form.append('source', source);

  let res: Response;
  try {
    res = await fetch('/api/analyze', { method: 'POST', body: form });
  } catch {
    throw new Error('Could not reach the analysis server. Please check your connection and try again.');
  }

  const data = await parseJsonSafe<{ record?: HistoryRecord } & Partial<AnalyzeErrorResponse>>(res);

  if (!res.ok) {
    throw new ApiAnalysisError(
      data.error || `Unable to process this audio file (HTTP ${res.status}).`,
      data.errorCode,
      data.record,
    );
  }
  if (!data.record) {
    throw new Error('Server returned an empty analysis response.');
  }
  return data.record;
}

export async function analyzeSampleClip(
  kind: 'male' | 'female' | 'ambiguous' | 'noisy',
): Promise<HistoryRecord> {
  const res = await fetch(`/api/analyze-sample/${kind}`, { method: 'POST' });
  const data = await parseJsonSafe<{ record?: HistoryRecord } & Partial<AnalyzeErrorResponse>>(res);

  if (!res.ok) {
    throw new ApiAnalysisError(
      data.error || 'Sample analysis failed.',
      data.errorCode,
      data.record,
    );
  }
  if (!data.record) throw new Error('Empty sample analysis result.');
  return data.record;
}

export async function fetchHistory(): Promise<HistoryRecord[]> {
  const res = await fetch('/api/history');
  if (!res.ok) throw new Error('Failed to load analysis history.');
  const data = await parseJsonSafe<{ records?: HistoryRecord[] }>(res);
  return data.records ?? [];
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete record.');
}

export async function clearAllHistory(): Promise<void> {
  const res = await fetch('/api/history', { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to clear history.');
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function qualityStatusLabel(status: QualityStatus): string {
  switch (status) {
    case 'optimal':
      return 'Optimal Signal';
    case 'acceptable':
      return 'Acceptable Quality';
    case 'warning_noisy':
      return 'Moderate Noise';
    case 'warning_clipping':
      return 'Minor Clipping';
    case 'rejected':
      return 'Rejected — Re-record';
  }
}

export function qualityStatusColor(status: QualityStatus): string {
  switch (status) {
    case 'optimal':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'acceptable':
      return 'text-blue-600 dark:text-blue-400';
    case 'warning_noisy':
    case 'warning_clipping':
      return 'text-amber-600 dark:text-amber-400';
    case 'rejected':
      return 'text-rose-600 dark:text-rose-400';
  }
}
