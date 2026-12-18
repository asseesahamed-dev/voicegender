import { useMemo, useState } from 'react';
import {
  AudioWaveform,
  Download,
  ExternalLink,
  Search,
  Trash2,
} from 'lucide-react';
import type { AppSection, HistoryRecord } from '../types.ts';
import { formatRelativeDate, qualityStatusColor, qualityStatusLabel } from '../utils/api.ts';

interface AnalysisHistoryProps {
  records: HistoryRecord[];
  onSelectRecord: (record: HistoryRecord, target: AppSection) => void;
  onDeleteRecord: (id: string) => void;
  onClearHistory: () => void;
  onNavigate: (section: AppSection) => void;
}

type FilterMode = 'all' | 'Male' | 'Female' | 'rejected';

export function AnalysisHistory({
  records,
  onSelectRecord,
  onDeleteRecord,
  onClearHistory,
  onNavigate,
}: AnalysisHistoryProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (filter === 'Male' && r.predictedGender !== 'Male') return false;
      if (filter === 'Female' && r.predictedGender !== 'Female') return false;
      if (filter === 'rejected' && r.qualityStatus !== 'rejected') return false;
      if (q && !r.filename.toLowerCase().includes(q) && !r.source.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [records, filter, query]);

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Analysis History
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Review, inspect, export, or remove previous voice classifications stored on the server.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/history/export"
              download="voxsense_analysis_history.csv"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>
            {records.length > 0 && (
              <>
                {confirmClear ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearHistory();
                        setConfirmClear(false);
                      }}
                      className="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Confirm Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear All
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Search + Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                { id: 'all', label: `All (${records.length})` },
                { id: 'Male', label: `Male (${records.filter((r) => r.predictedGender === 'Male').length})` },
                { id: 'Female', label: `Female (${records.filter((r) => r.predictedGender === 'Female').length})` },
                { id: 'rejected', label: `Rejected (${records.filter((r) => r.qualityStatus === 'rejected').length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by filename..."
              aria-label="Filter history by filename"
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        {/* Table / Empty State */}
        {filtered.length === 0 ? (
          <div className="py-14 text-center space-y-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            <AudioWaveform className="w-9 h-9 mx-auto text-slate-400" />
            <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {records.length === 0 ? 'No analysis history yet' : 'No matching records found'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {records.length === 0
                ? 'Every recording, uploaded audio clip, or sample run will be saved here with full acoustic playback.'
                : 'Try adjusting your search query or switching the category filter tab.'}
            </p>
            {records.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('record')}
                className="mt-1 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 cursor-pointer"
              >
                Analyze First Voice
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 text-left font-medium">Sample</th>
                  <th className="py-2.5 text-left font-medium">Source</th>
                  <th className="py-2.5 text-left font-medium">Prediction</th>
                  <th className="py-2.5 text-right font-medium">Confidence</th>
                  <th className="py-2.5 text-right font-medium">Mean F0</th>
                  <th className="py-2.5 text-right font-medium">HNR</th>
                  <th className="py-2.5 text-right font-medium">Duration</th>
                  <th className="py-2.5 text-left font-medium pl-4">Quality</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((rec) => (
                  <tr
                    key={rec.id}
                    className="hover:bg-slate-100/60 dark:hover:bg-slate-800/40 transition-colors text-slate-800 dark:text-slate-200"
                  >
                    <td className="py-3 pr-3 max-w-[210px]">
                      <div className="font-medium truncate">{rec.filename}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatRelativeDate(rec.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 pr-2 capitalize text-slate-600 dark:text-slate-400">{rec.source}</td>
                    <td className="py-3 pr-2">
                      {rec.predictedGender ? (
                        <span
                          className={`font-semibold ${
                            rec.predictedGender === 'Female'
                              ? 'text-violet-600 dark:text-violet-400'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          {rec.predictedGender}
                        </span>
                      ) : (
                        <span className="font-medium text-rose-600 dark:text-rose-400">Rejected</span>
                      )}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">
                      {rec.confidence !== null ? `${rec.confidence.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">
                      {rec.meanPitch > 0 ? `${rec.meanPitch.toFixed(1)} Hz` : '—'}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">
                      {rec.hnrDb > 0 ? `${rec.hnrDb.toFixed(1)} dB` : '—'}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">{rec.durationSec.toFixed(1)}s</td>
                    <td className={`py-3 pl-4 whitespace-nowrap ${qualityStatusColor(rec.qualityStatus)}`}>
                      {qualityStatusLabel(rec.qualityStatus)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectRecord(rec, 'results')}
                          aria-label={`Inspect ${rec.filename}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec.id)}
                          aria-label={`Delete ${rec.filename}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
