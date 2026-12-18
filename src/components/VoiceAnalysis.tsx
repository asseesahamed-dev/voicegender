import { ArrowRight, AudioWaveform, Mic, Upload } from 'lucide-react';
import type { AppSection, HistoryRecord } from '../types.ts';
import { qualityStatusColor, qualityStatusLabel } from '../utils/api.ts';
import { AudioPlayer } from './AudioPlayer.tsx';
import { MfccChart, PitchContourChart, SpectrumChart, WaveformChart } from './ChartsPanel.tsx';
import { SpectrogramCanvas } from './SpectrogramCanvas.tsx';

interface VoiceAnalysisProps {
  record: HistoryRecord | null;
  isDark: boolean;
  onNavigate: (section: AppSection) => void;
}

export function VoiceAnalysis({ record, isDark, onNavigate }: VoiceAnalysisProps) {
  if (!record) {
    return (
      <div className="glass-panel rounded-2xl p-12 text-center space-y-4">
        <AudioWaveform className="w-10 h-10 mx-auto text-slate-400" />
        <div className="space-y-1">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            No acoustic analysis selected
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Record your voice or upload an audio clip to inspect extracted pitch contours, perturbation measures,
            spectral distributions, spectrograms, and MFCC coefficients.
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

  const f = record.features;

  const acousticGroups = [
    {
      title: 'Fundamental Frequency (Pitch)',
      rows: [
        { label: 'Mean Pitch (F0)', value: f.meanPitch.toFixed(1), unit: 'Hz' },
        { label: 'Median Pitch', value: f.medianPitch.toFixed(1), unit: 'Hz' },
        { label: 'Pitch Variation (SD)', value: f.pitchStd.toFixed(1), unit: 'Hz' },
        { label: '5th–95th Percentile', value: `${f.minPitch.toFixed(0)}–${f.maxPitch.toFixed(0)}`, unit: 'Hz' },
        { label: 'Voiced Ratio', value: (f.voicedRatio * 100).toFixed(1), unit: '%' },
      ],
    },
    {
      title: 'Voice Perturbation & Quality',
      rows: [
        { label: 'Jitter (Local)', value: f.jitterPercent.toFixed(3), unit: '%' },
        { label: 'Shimmer (Local)', value: f.shimmerPercent.toFixed(3), unit: '%' },
        { label: 'Harmonic-to-Noise (HNR)', value: f.hnrDb.toFixed(2), unit: 'dB' },
        { label: 'Estimated SNR', value: f.snrDb.toFixed(1), unit: 'dB' },
        { label: 'Clipping Ratio', value: (f.clippingRatio * 100).toFixed(2), unit: '%' },
      ],
    },
    {
      title: 'Spectral & Energy Features',
      rows: [
        { label: 'Spectral Centroid', value: f.spectralCentroid.toFixed(1), unit: 'Hz' },
        { label: 'Spectral Bandwidth', value: f.spectralBandwidth.toFixed(1), unit: 'Hz' },
        { label: 'Spectral Rolloff (85%)', value: f.spectralRolloff.toFixed(1), unit: 'Hz' },
        { label: 'Spectral Flatness', value: f.spectralFlatness.toFixed(4), unit: '' },
        { label: 'Zero-Crossing Rate', value: f.zcr.toFixed(4), unit: '' },
        { label: 'RMS Energy / Intensity', value: `${f.rmsEnergy.toFixed(4)} (${f.intensityDb.toFixed(1)})`, unit: 'dBFS' },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Audio Playback */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white truncate">
              Voice Analysis
            </h1>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-xs">
                {record.filename}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{f.durationSec.toFixed(2)}s ({f.voicedDurationSec.toFixed(2)}s voiced)</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{(f.sampleRate / 1000).toFixed(0)} kHz mono</span>
              <span aria-hidden="true">·</span>
              <span className={qualityStatusColor(record.qualityStatus)}>
                {qualityStatusLabel(record.qualityStatus)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('results')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Prediction Summary
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <AudioPlayer src={record.audioUrl} label={record.filename} durationHint={record.durationSec} />
      </div>

      {/* Waveform + Pitch Contour */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Time-Domain Audio Waveform
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Peak min/max amplitude envelope normalized across {f.durationSec.toFixed(2)} seconds
            </p>
          </div>
          <WaveformChart data={f.waveform} isDark={isDark} />
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Fundamental Frequency (F0) Contour
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                YIN pitch tracking with parabolic interpolation (gaps indicate unvoiced frames)
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-violet-600 dark:text-violet-400 shrink-0">
              μ = {f.meanPitch.toFixed(1)} Hz
            </span>
          </div>
          <PitchContourChart data={f.pitchContour} meanPitch={f.meanPitch} isDark={isDark} />
        </div>
      </div>

      {/* Frequency Spectrum + MFCC Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Average FFT Frequency Spectrum
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Normalized log-magnitude distribution from 0 to 4.0 kHz across voiced frames
            </p>
          </div>
          <SpectrumChart data={f.frequencySpectrum} isDark={isDark} />
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              MFCC Profile (Coefficients 1–13)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              26-band triangular Mel filterbank log energies transformed via DCT-II
            </p>
          </div>
          <MfccChart mfcc={f.mfcc} isDark={isDark} />
        </div>
      </div>

      {/* Time-Frequency Spectrogram */}
      {f.spectrogram.length > 0 && (
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Short-Time Fourier Transform (STFT) Spectrogram
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hover over the canvas to inspect time, frequency, and relative harmonic energy
            </p>
          </div>
          <SpectrogramCanvas matrix={f.spectrogram} durationSec={f.durationSec} isDark={isDark} />
        </div>
      )}

      {/* Detailed Extracted Feature Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {acousticGroups.map((group) => (
          <div key={group.title} className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{group.title}</h3>
            <dl className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
              {group.rows.map((row) => (
                <div key={row.label} className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-xs text-slate-600 dark:text-slate-400">{row.label}</dt>
                  <dd className="font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100 text-right">
                    {row.value}
                    {row.unit && (
                      <span className="text-[11px] font-normal text-slate-400 ml-1">{row.unit}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
