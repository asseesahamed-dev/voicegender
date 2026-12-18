export type GenderLabel = 'Male' | 'Female';

export type QualityStatus =
  | 'optimal'
  | 'acceptable'
  | 'warning_noisy'
  | 'warning_clipping'
  | 'rejected';

export interface PitchPoint {
  time: number;
  f0: number | null;
}

export interface SpectrumPoint {
  freq: number;
  db: number;
}

export interface WaveformBucket {
  time: number;
  min: number;
  max: number;
  rms: number;
}

export interface AcousticFeatures {
  durationSec: number;
  sampleRate: number;
  voicedDurationSec: number;
  voicedRatio: number;
  snrDb: number;
  clippingRatio: number;
  meanPitch: number;
  medianPitch: number;
  minPitch: number;
  maxPitch: number;
  pitchStd: number;
  jitterPercent: number;
  shimmerPercent: number;
  hnrDb: number;
  spectralCentroid: number;
  spectralBandwidth: number;
  spectralRolloff: number;
  spectralFlatness: number;
  zcr: number;
  rmsEnergy: number;
  intensityDb: number;
  peakDb: number;
  mfcc: number[];
  featureVector: number[];
  waveform: WaveformBucket[];
  pitchContour: PitchPoint[];
  frequencySpectrum: SpectrumPoint[];
  spectrogram: number[][];
  qualityStatus: QualityStatus;
  qualityMessage: string;
}

export interface ModelVote {
  model: 'Random Forest' | 'SVM (RBF)' | 'Logistic Regression';
  prediction: GenderLabel;
  probabilityFemale: number;
  confidence: number;
}

export interface PredictionResult {
  predictedGender: GenderLabel;
  confidence: number;
  probabilityFemale: number;
  probabilityMale: number;
  rawVoteFemale: number;
  decisionMargin: number;
  reliabilityTier: 'High' | 'Moderate' | 'Low';
  consensusCount: number;
  modelVotes: ModelVote[];
  featureContributions: {
    name: string;
    value: number;
    unit: string;
    zScore: number;
    leaning: GenderLabel;
    importance: number;
  }[];
  analysisStatus: string;
  disclaimer: string;
}

export interface HistoryRecord {
  id: string;
  createdAt: string;
  filename: string;
  source: 'record' | 'upload' | 'sample';
  durationSec: number;
  audioUrl: string;
  mimeType: string;
  qualityStatus: QualityStatus;
  qualityMessage: string;
  predictedGender: GenderLabel | null;
  confidence: number | null;
  probabilityFemale: number | null;
  meanPitch: number;
  medianPitch: number;
  hnrDb: number;
  features: AcousticFeatures;
  prediction: PredictionResult | null;
  errorCode?: string;
}

export interface ModelMetrics {
  name: string;
  algorithm: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  rocAuc: number;
  brierScore: number;
  confusionMatrix: [[number, number], [number, number]];
  isPrimary: boolean;
}

export interface ModelSummary {
  trainedAt: string;
  datasetDescription: string;
  totalSamples: number;
  maleSamples: number;
  femaleSamples: number;
  customSamples: number;
  trainSamples: number;
  testSamples: number;
  featureCount: number;
  featureNames: string[];
  calibrationMethod: string;
  plattParams: { a: number; b: number };
  models: ModelMetrics[];
  featureImportances: { name: string; label: string; importance: number }[];
}

export interface AnalyzeErrorResponse {
  error: string;
  errorCode: 'too_short' | 'silent' | 'no_voice' | 'too_noisy' | 'unsupported_format' | 'decode_failed' | 'server_error';
  features?: Partial<AcousticFeatures>;
  record?: HistoryRecord;
}

export type AppSection =
  | 'dashboard'
  | 'record'
  | 'upload'
  | 'analysis'
  | 'results'
  | 'history';
