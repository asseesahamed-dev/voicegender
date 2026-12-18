import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Mic,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import type { AppSection, HistoryRecord } from '../types.ts';
import { formatRelativeDate, qualityStatusColor, qualityStatusLabel } from '../utils/api.ts';
import { AudioPlayer } from './AudioPlayer.tsx';
import { PitchContourChart, WaveformChart } from './ChartsPanel.tsx';

interface PredictionResultsProps {
  record: HistoryRecord | null;
  isDark: boolean;
  onNavigate: (section: AppSection) => void;
}

export function PredictionResults({ record, isDark, onNavigate }: PredictionResultsProps) {
  if (!record) {
    return (
      <div className="glass-panel rounded-2xl p-12 text-center space-y-4">
        <Activity className="w-10 h-10 mx-auto text-slate-400" />
        <div className="space-y-1">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            No prediction available yet
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Analyze a recorded voice or uploaded audio file to inspect the calibrated Male/Female classification,
            model consensus, and acoustic drivers.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('record')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Mic className="w-4 h-4" />
            Record Voice
          </button>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Upload Audio
          </button>
        </div>
      </div>
    );
  }

  const pred = record.prediction;
  const f = record.features;
  const isRejected = record.qualityStatus === 'rejected' || !pred;

  const QualityIcon =
    record.qualityStatus === 'optimal' || record.qualityStatus === 'acceptable'
      ? CheckCircle2
      : record.qualityStatus === 'rejected'
        ? XCircle
        : AlertTriangle;

  return (
    <div className="space-y-6">
      {/* Main Prediction Banner */}
      <section className="glass-panel rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
              <span className="font-medium text-slate-700 dark:text-slate-300">{record.filename}</span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeDate(record.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{record.source}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Prediction Results
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('analysis')}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect Full Acoustics
            </button>
            <button
              type="button"
              onClick={() => onNavigate('record')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              Record Another
            </button>
          </div>
        </div>

        {/* Rejected State */}
        {isRejected ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 flex flex-col sm:flex-row items-start gap-4">
            <ShieldAlert className="w-8 h-8 text-rose-600 dark:text-rose-400 shrink-0" />
            <div className="space-y-2 flex-1">
              <h2 className="font-display text-xl font-bold text-rose-900 dark:text-rose-100">
                Sample Rejected by Audio Quality Gate
              </h2>
              <p className="text-sm text-rose-800 dark:text-rose-200 leading-relaxed">
                {record.qualityMessage}
              </p>
              <div className="text-xs font-mono tabular-nums text-rose-700 dark:text-rose-300 flex flex-wrap gap-x-3 pt-1">
                <span>Duration: {f.durationSec.toFixed(2)}s</span>
                <span aria-hidden="true">·</span>
                <span>Voiced: {f.voicedDurationSec.toFixed(2)}s</span>
                <span aria-hidden="true">·</span>
                <span>SNR: {f.snrDb.toFixed(1)} dB</span>
                <span aria-hidden="true">·</span>
                <span>HNR: {f.hnrDb.toFixed(1)} dB</span>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('record')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Try Recording Again
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border border-rose-400/50 text-rose-800 dark:text-rose-200 hover:bg-rose-500/10 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Another File
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Classified State */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-3">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Predicted Voice Category (Calibrated Random Forest)
              </div>
              <div
                className={`font-display text-5xl lg:text-6xl font-bold tracking-tight ${
                  pred.predictedGender === 'Female'
                    ? 'text-violet-600 dark:text-violet-400'
                    : 'text-blue-600 dark:text-blue-400'
                }`}
              >
                {pred.predictedGender}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
                <span className="font-mono font-semibold tabular-nums">
                  {pred.confidence.toFixed(1)}% calibrated confidence
                </span>
                <span aria-hidden="true">·</span>
                <span>{pred.reliabilityTier} reliability</span>
                <span aria-hidden="true">·</span>
                <span>{pred.consensusCount}/3 models agree</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                {pred.analysisStatus}
              </p>
            </div>

            <div className="lg:col-span-7 space-y-4">
              {/* Dual Probability Spectrum */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-blue-600 dark:text-blue-400 font-semibold">
                    Male · {pred.probabilityMale.toFixed(1)}%
                  </span>
                  <span className="text-slate-400">Decision Boundary (50%)</span>
                  <span className="text-violet-600 dark:text-violet-400 font-semibold">
                    Female · {pred.probabilityFemale.toFixed(1)}%
                  </span>
                </div>
                <div className="relative h-4 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                  <div
                    className="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-500"
                    style={{ width: `${pred.probabilityMale}%` }}
                  />
                  <div
                    className="h-full bg-gradient-to-r from-violet-400 to-violet-600 transition-all duration-500"
                    style={{ width: `${pred.probabilityFemale}%` }}
                  />
                  <div
                    aria-hidden="true"
                    className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-white/90 dark:bg-slate-950/90"
                  />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex flex-wrap justify-between gap-2">
                  <span>Raw Forest Vote (Female): {pred.rawVoteFemale.toFixed(1)}%</span>
                  <span>Calibrated Decision Margin: {pred.decisionMargin.toFixed(1)} pts</span>
                </div>
              </div>

              {/* Quality Gate Status */}
              <div className="flex items-start gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <QualityIcon className={`w-4 h-4 shrink-0 mt-0.5 ${qualityStatusColor(record.qualityStatus)}`} />
                <div className="text-xs">
                  <span className={`font-semibold ${qualityStatusColor(record.qualityStatus)}`}>
                    {qualityStatusLabel(record.qualityStatus)}:
                  </span>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{record.qualityMessage}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        <AudioPlayer src={record.audioUrl} label={record.filename} durationHint={record.durationSec} />
      </section>

      {/* Model Consensus & Feature Contributions */}
      {pred && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Classifier Consensus
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Comparison across Random Forest (primary), RBF-SVM, and Logistic Regression
              </p>
            </div>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {pred.modelVotes.map((vote) => (
                <div key={vote.model} className="py-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {vote.model}
                      {vote.model === 'Random Forest' && (
                        <span className="ml-2 text-[11px] font-normal text-violet-600 dark:text-violet-400">
                          Primary
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-sm font-semibold ${
                        vote.prediction === 'Female'
                          ? 'text-violet-600 dark:text-violet-400'
                          : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {vote.prediction}{' '}
                      <span className="font-mono text-xs tabular-nums opacity-85">
                        ({vote.confidence.toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        vote.prediction === 'Female' ? 'bg-violet-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${vote.confidence}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Key Acoustic Drivers
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Highest-importance features showing which vocal-range centroid this clip sits closer to
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 text-left font-medium">Acoustic Feature</th>
                    <th className="py-2 text-right font-medium">Measured</th>
                    <th className="py-2 text-right font-medium">Z-Score</th>
                    <th className="py-2 text-right font-medium">Importance</th>
                    <th className="py-2 text-right font-medium">Closest Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {pred.featureContributions.map((fc) => (
                    <tr key={fc.name} className="text-slate-800 dark:text-slate-200">
                      <td className="py-2.5 pr-2 font-medium">{fc.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {fc.value}
                        {fc.unit && <span className="text-slate-400 ml-1">{fc.unit}</span>}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {fc.zScore > 0 ? `+${fc.zScore.toFixed(2)}` : fc.zScore.toFixed(2)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{fc.importance.toFixed(1)}%</td>
                      <td
                        className={`py-2.5 text-right font-semibold ${
                          fc.leaning === 'Female'
                            ? 'text-violet-600 dark:text-violet-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {fc.leaning}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Waveform + Pitch Overview */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Audio Waveform
          </h3>
          <WaveformChart data={f.waveform} isDark={isDark} />
        </div>
        <div className="glass-panel rounded-2xl p-6 space-y-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Pitch (F0) Contour
          </h3>
          <PitchContourChart data={f.pitchContour} meanPitch={f.meanPitch} isDark={isDark} />
        </div>
      </section>

      {pred && (
        <p className="text-xs text-slate-500 dark:text-slate-400 text-center max-w-2xl mx-auto">
          {pred.disclaimer}
        </p>
      )}
    </div>
  );
}
