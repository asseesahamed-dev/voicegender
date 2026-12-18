import { useRef, useState } from 'react';
import {
  ArrowRight,
  AudioWaveform,
  Database,
  Mic,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { AppSection, GenderLabel, HistoryRecord, ModelSummary } from '../types.ts';
import {
  addLabeledSample,
  clearCustomSamples,
  formatRelativeDate,
  qualityStatusColor,
  qualityStatusLabel,
  retrainModel,
} from '../utils/api.ts';
import { ConfusionMatrixGrid, ModelComparisonChart } from './ChartsPanel.tsx';

interface HomeDashboardProps {
  modelSummary: ModelSummary | null;
  history: HistoryRecord[];
  isDark: boolean;
  isBusy: boolean;
  onNavigate: (section: AppSection) => void;
  onSelectRecord: (record: HistoryRecord) => void;
  onRunSample: (kind: 'male' | 'female' | 'ambiguous' | 'noisy') => void;
  onModelUpdated: (summary: ModelSummary) => void;
}

export function HomeDashboard({
  modelSummary,
  history,
  isDark,
  isBusy,
  onNavigate,
  onSelectRecord,
  onRunSample,
  onModelUpdated,
}: HomeDashboardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sampleLabel, setSampleLabel] = useState<GenderLabel>('Male');
  const [trainingBusy, setTrainingBusy] = useState(false);
  const [trainingMsg, setTrainingMsg] = useState<string | null>(null);
  const [trainingError, setTrainingError] = useState<string | null>(null);

  const primaryModel = modelSummary?.models.find((m) => m.isPrimary) ?? modelSummary?.models[0];
  const recent = history.slice(0, 5);
  const topFeatures = modelSummary?.featureImportances.slice(0, 6) ?? [];

  const handleRetrain = async () => {
    setTrainingBusy(true);
    setTrainingError(null);
    setTrainingMsg(null);
    try {
      const updated = await retrainModel();
      onModelUpdated(updated);
      setTrainingMsg(
        `Retrained on ${updated.totalSamples} samples (${updated.trainSamples} train / ${updated.testSamples} held-out test).`,
      );
    } catch (err) {
      setTrainingError(err instanceof Error ? err.message : 'Retraining failed.');
    } finally {
      setTrainingBusy(false);
    }
  };

  const handleAddSample = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTrainingBusy(true);
    setTrainingError(null);
    setTrainingMsg(null);
    try {
      const res = await addLabeledSample(file, sampleLabel);
      onModelUpdated(res.summary);
      setTrainingMsg(`Added "${res.added.filename}" (${res.added.label}) and retrained all 3 classifiers.`);
    } catch (err) {
      setTrainingError(err instanceof Error ? err.message : 'Could not add labeled sample.');
    } finally {
      setTrainingBusy(false);
    }
  };

  const handleResetDataset = async () => {
    setTrainingBusy(true);
    setTrainingError(null);
    setTrainingMsg(null);
    try {
      const updated = await clearCustomSamples();
      onModelUpdated(updated);
      setTrainingMsg('Reset to the baseline 240-sample acoustic corpus and retrained.');
    } catch (err) {
      setTrainingError(err instanceof Error ? err.message : 'Failed to reset dataset.');
    } finally {
      setTrainingBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Hero Focus Banner */}
      <section className="glass-panel rounded-2xl p-6 lg:p-8 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 w-80 h-80 rounded-full bg-violet-600/15 dark:bg-violet-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-20 -bottom-28 w-72 h-72 rounded-full bg-blue-600/12 dark:bg-blue-500/18 blur-3xl"
        />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="text-xs font-medium text-violet-700 dark:text-violet-300">
              Acoustic Signal Processing · Calibrated Ensemble Inference
            </div>
            <h1 className="font-display text-3xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] [text-wrap:balance]">
              Analyze human speech with calibrated acoustic modeling.
            </h1>
            <p className="text-sm lg:text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Record directly from your microphone or upload WAV, MP3, M4A, OGG, or WEBM files. VoxSense extracts
              fundamental frequency (F0), jitter, shimmer, harmonic-to-noise ratio, spectral features, and 13 MFCCs
              to classify vocal range using a leak-free, Platt-calibrated Random Forest model.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('record')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 transition-all active:scale-[0.99] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Open Recording Studio
              </button>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Audio File
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Try a synthesized reference waveform through the live backend pipeline
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { kind: 'male', title: 'Male Baritone', meta: '112 Hz · Clear' },
                  { kind: 'female', title: 'Female Mezzo', meta: '218 Hz · Clear' },
                  { kind: 'ambiguous', title: 'Overlap Range', meta: '162 Hz · Borderline' },
                  { kind: 'noisy', title: 'Noise Gate Test', meta: 'Low SNR · Rejected' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onRunSample(item.kind)}
                  className="text-left p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white/70 dark:bg-slate-950/45 hover:border-violet-400/70 dark:hover:border-violet-500/60 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                    {item.meta}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Primary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Random Forest Accuracy',
            value: primaryModel ? `${primaryModel.accuracy.toFixed(1)}%` : '—',
            sub: primaryModel ? `F1 ${primaryModel.f1Score.toFixed(1)}% · AUC ${primaryModel.rocAuc.toFixed(3)}` : 'Loading',
          },
          {
            label: 'Calibration Brier Score',
            value: primaryModel ? primaryModel.brierScore.toFixed(4) : '—',
            sub: 'Out-of-bag Platt sigmoid',
          },
          {
            label: 'Extracted Features',
            value: modelSummary ? `${modelSummary.featureCount}` : '25',
            sub: 'F0 · Perturbation · Spectral · MFCC',
          },
          {
            label: 'Saved Analyses',
            value: `${history.length}`,
            sub: `${history.filter((h) => h.predictedGender !== null).length} classified · ${history.filter((h) => h.qualityStatus === 'rejected').length} rejected`,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-panel rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</div>
            <div className="font-mono text-2xl lg:text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {kpi.value}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </section>

      {/* Model Evaluation & Confusion Matrix */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Held-out Classifier Evaluation
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {modelSummary
                  ? `Stratified split: ${modelSummary.trainSamples} train · ${modelSummary.testSamples} unseen test samples (scaler fit on train fold only)`
                  : 'Loading evaluation metrics...'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-violet-600" /> Accuracy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Precision
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500" /> Recall
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500" /> F1
              </span>
            </div>
          </div>

          {modelSummary && <ModelComparisonChart models={modelSummary.models} isDark={isDark} />}

          {modelSummary && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 text-left font-medium">Model</th>
                    <th className="py-2 text-right font-medium">Acc</th>
                    <th className="py-2 text-right font-medium">Prec</th>
                    <th className="py-2 text-right font-medium">Rec</th>
                    <th className="py-2 text-right font-medium">F1</th>
                    <th className="py-2 text-right font-medium">AUC</th>
                    <th className="py-2 text-right font-medium">Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {modelSummary.models.map((m) => (
                    <tr key={m.name} className="text-slate-800 dark:text-slate-200">
                      <td className="py-2.5 pr-2">
                        <div className="font-medium">
                          {m.name}
                          {m.isPrimary && (
                            <span className="ml-2 text-[11px] font-normal text-violet-600 dark:text-violet-400">
                              Primary
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.accuracy.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.precision.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.recall.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.f1Score.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.rocAuc.toFixed(3)}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.brierScore.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 flex flex-col gap-6">
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Random Forest Confusion Matrix
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Evaluated strictly on the held-out test fold ({modelSummary?.testSamples ?? 0} samples)
              </p>
            </div>
            {primaryModel && <ConfusionMatrixGrid matrix={primaryModel.confusionMatrix} />}
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Top Gini Feature Importances
            </h3>
            <div className="space-y-2.5">
              {topFeatures.map((fi) => {
                const maxImp = topFeatures[0]?.importance || 1;
                const pct = Math.min(100, (fi.importance / maxImp) * 100);
                return (
                  <div key={fi.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">{fi.label}</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {fi.importance.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-600 to-blue-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Dataset & Live Retraining + Recent History */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Dataset & Live Retraining
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {modelSummary?.datasetDescription ??
                  'Loading dataset metadata...'}
              </p>
            </div>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums flex flex-wrap gap-x-3 gap-y-1">
            <span>{modelSummary?.maleSamples ?? 0} Male</span>
            <span aria-hidden="true">·</span>
            <span>{modelSummary?.femaleSamples ?? 0} Female</span>
            <span aria-hidden="true">·</span>
            <span>{modelSummary?.customSamples ?? 0} User-added</span>
          </div>

          <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Contribute a real labeled recording to retrain live
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
                {(['Male', 'Female'] as const).map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setSampleLabel(lbl)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      sampleLabel === lbl
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.ogg,.m4a,.webm,.flac,.aac"
                onChange={handleAddSample}
                className="hidden"
              />
              <button
                type="button"
                disabled={trainingBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Add {sampleLabel} Sample
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={trainingBusy}
                onClick={handleRetrain}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${trainingBusy ? 'animate-spin' : ''}`} />
                {trainingBusy ? 'Training...' : 'Retrain Models'}
              </button>
              {(modelSummary?.customSamples ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={trainingBusy}
                  onClick={handleResetDataset}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Baseline
                </button>
              )}
            </div>
            {trainingMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{trainingMsg}</p>}
            {trainingError && <p className="text-xs text-rose-600 dark:text-rose-400">{trainingError}</p>}
          </div>
        </div>

        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Recent Analysis Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View All History
            </button>
          </div>

          {recent.length === 0 ? (
            <div className="py-10 text-center space-y-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              <AudioWaveform className="w-8 h-8 mx-auto text-slate-400" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No voice samples analyzed yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                Record a clip in the studio, upload an audio file, or launch one of the synthesized test waveforms
                above to see live predictions and acoustic breakdowns.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {recent.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onSelectRecord(rec)}
                  className="w-full py-3 px-2 -mx-2 rounded-lg hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {rec.filename}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                      <span>{formatRelativeDate(rec.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{rec.durationSec.toFixed(1)}s</span>
                      <span aria-hidden="true">·</span>
                      <span className={qualityStatusColor(rec.qualityStatus)}>
                        {qualityStatusLabel(rec.qualityStatus)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {rec.predictedGender ? (
                      <>
                        <div
                          className={`text-sm font-semibold ${
                            rec.predictedGender === 'Female'
                              ? 'text-violet-600 dark:text-violet-400'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          {rec.predictedGender}
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {rec.confidence?.toFixed(1)}% · {rec.meanPitch.toFixed(0)} Hz
                        </div>
                      </>
                    ) : (
                      <div className="text-xs font-medium text-rose-600 dark:text-rose-400">Rejected</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
