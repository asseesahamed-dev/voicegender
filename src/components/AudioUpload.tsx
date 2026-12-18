import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileAudio,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AudioPlayer } from './AudioPlayer.tsx';

interface AudioUploadProps {
  isAnalyzing: boolean;
  analysisError: string | null;
  onAnalyzeFile: (file: File, filename: string, source: 'upload') => void;
  onRunSample: (kind: 'male' | 'female' | 'ambiguous' | 'noisy') => void;
  onClearError: () => void;
}

const SUPPORTED_EXTS = [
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
];
const MAX_SIZE_BYTES = 20 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AudioUpload({
  isAnalyzing,
  analysisError,
  onAnalyzeFile,
  onRunSample,
  onClearError,
}: AudioUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const revokePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokePreview();
    };
  }, []);

  const validateAndSelect = (file: File) => {
    onClearError();
    setLocalError(null);
    const lowerName = file.name.toLowerCase();
    const hasExt = SUPPORTED_EXTS.some((ext) => lowerName.endsWith(ext));
    const hasMime =
      file.type.startsWith('audio/') ||
      file.type === 'video/webm' ||
      file.type === 'video/mp4' ||
      file.type === 'video/ogg';

    if (!hasExt && !hasMime) {
      setLocalError(
        `Unsupported format "${file.name}". Upload a WAV, MP3, M4A, MP4, OGG, WEBM, FLAC, or AAC audio file.`,
      );
      return;
    }
    if (file.size === 0) {
      setLocalError('Selected file is empty (0 bytes).');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setLocalError(`File exceeds the 20 MB upload limit (${formatBytes(file.size)}).`);
      return;
    }
    revokePreview();
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setSelectedFile(file);
    setPreviewUrl(url);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndSelect(file);
  };

  const handleRemove = () => {
    onClearError();
    setLocalError(null);
    revokePreview();
    setPreviewUrl(null);
    setSelectedFile(null);
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Audio Upload
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload a voice recording up to 20 MB. Files are decoded server-side with FFmpeg into 16 kHz mono PCM for
            analysis and normalized playback.
          </p>
        </div>

        {(localError || analysisError) && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-sm text-rose-800 dark:text-rose-200 space-y-1">
              <div className="font-semibold">Audio upload could not be processed</div>
              <p className="text-xs leading-relaxed opacity-90">{localError || analysisError}</p>
            </div>
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
          className={`rounded-2xl border-2 border-dashed p-10 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-violet-500 bg-violet-500/10'
              : 'border-slate-300 dark:border-slate-700 hover:border-violet-400 dark:hover:border-violet-500/70 bg-slate-50/70 dark:bg-slate-950/40'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.m4a,.mp4,.webm,.flac,.aac,.opus,.mpeg,.mpga,.3gp,.wma"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) validateAndSelect(file);
            }}
            className="hidden"
          />
          <div className="w-12 h-12 rounded-xl mx-auto mb-4 bg-gradient-to-br from-violet-600/15 to-blue-600/15 border border-violet-500/25 flex items-center justify-center text-violet-600 dark:text-violet-400">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            Drop an audio file here, or click to browse
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono">
            WAV · MP3 · M4A · MP4 · OGG · WEBM · FLAC · AAC (max 20 MB · up to 120s)
          </div>
        </div>

        {/* Selected File Preview */}
        {selectedFile && previewUrl && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileAudio className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {selectedFile.name}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBytes(selectedFile.size)} · {selectedFile.type || 'audio file'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemove}
                aria-label="Remove selected file"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <AudioPlayer src={previewUrl} label="Selected Audio Preview" />

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => onAnalyzeFile(selectedFile, selectedFile.name, 'upload')}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 transition-all disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isAnalyzing ? 'Analyzing Audio...' : 'Analyze Uploaded File'}
              </button>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleRemove}
                className="px-4 py-2.5 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Choose Another File
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reference WAV Test Files */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Reference WAV Samples
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Download real synthesized WAV files to test the upload pipeline, or run them directly through the backend.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              { kind: 'male', label: 'Male Baritone', meta: '112 Hz · 2.8s WAV' },
              { kind: 'female', label: 'Female Mezzo', meta: '218 Hz · 2.8s WAV' },
              { kind: 'ambiguous', label: 'Overlap Range', meta: '162 Hz · 2.8s WAV' },
              { kind: 'noisy', label: 'Noisy Clip', meta: 'White noise · 1.8s WAV' },
            ] as const
          ).map((s) => (
            <div
              key={s.kind}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{s.label}</div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {s.meta}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => onRunSample(s.kind)}
                  className="flex-1 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-slate-900 dark:bg-violet-600 hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {isAnalyzing ? 'Analyzing...' : 'Analyze'}
                </button>
                <a
                  href={`/api/sample-audio/${s.kind}`}
                  download
                  aria-label={`Download ${s.label} WAV`}
                  className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
