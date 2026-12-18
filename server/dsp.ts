import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AcousticFeatures, PitchPoint, QualityStatus, SpectrumPoint, WaveformBucket } from '../src/types.ts';

const execFileAsync = promisify(execFile);

export const SAMPLE_RATE = 16000;
export const MAX_DURATION_SEC = 120;

export const FEATURE_NAMES: string[] = [
  'meanPitch',
  'medianPitch',
  'pitchStd',
  'jitterPercent',
  'shimmerPercent',
  'hnrDb',
  'spectralCentroid',
  'spectralBandwidth',
  'spectralRolloff',
  'spectralFlatness',
  'zcr',
  'rmsEnergy',
  'mfcc1',
  'mfcc2',
  'mfcc3',
  'mfcc4',
  'mfcc5',
  'mfcc6',
  'mfcc7',
  'mfcc8',
  'mfcc9',
  'mfcc10',
  'mfcc11',
  'mfcc12',
  'mfcc13',
];

export const FEATURE_METADATA: Record<string, { label: string; unit: string }> = {
  meanPitch: { label: 'Mean Pitch (F0)', unit: 'Hz' },
  medianPitch: { label: 'Median Pitch', unit: 'Hz' },
  pitchStd: { label: 'Pitch Variation (SD)', unit: 'Hz' },
  jitterPercent: { label: 'Jitter (Local)', unit: '%' },
  shimmerPercent: { label: 'Shimmer (Local)', unit: '%' },
  hnrDb: { label: 'Harmonic-to-Noise', unit: 'dB' },
  spectralCentroid: { label: 'Spectral Centroid', unit: 'Hz' },
  spectralBandwidth: { label: 'Spectral Bandwidth', unit: 'Hz' },
  spectralRolloff: { label: 'Spectral Rolloff (85%)', unit: 'Hz' },
  spectralFlatness: { label: 'Spectral Flatness', unit: '' },
  zcr: { label: 'Zero-Crossing Rate', unit: '' },
  rmsEnergy: { label: 'RMS Energy', unit: '' },
  mfcc1: { label: 'MFCC 1', unit: '' },
  mfcc2: { label: 'MFCC 2', unit: '' },
  mfcc3: { label: 'MFCC 3', unit: '' },
  mfcc4: { label: 'MFCC 4', unit: '' },
  mfcc5: { label: 'MFCC 5', unit: '' },
  mfcc6: { label: 'MFCC 6', unit: '' },
  mfcc7: { label: 'MFCC 7', unit: '' },
  mfcc8: { label: 'MFCC 8', unit: '' },
  mfcc9: { label: 'MFCC 9', unit: '' },
  mfcc10: { label: 'MFCC 10', unit: '' },
  mfcc11: { label: 'MFCC 11', unit: '' },
  mfcc12: { label: 'MFCC 12', unit: '' },
  mfcc13: { label: 'MFCC 13', unit: '' },
};

/**
 * Decodes any FFmpeg-supported audio file (WAV, MP3, OGG, M4A, WEBM, FLAC, AAC)
 * into mono 16kHz 32-bit float PCM using execFile (no shell interpolation).
 */
export async function decodeAudioToPcm(inputPath: string): Promise<Float32Array> {
  try {
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        inputPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(SAMPLE_RATE),
        '-t',
        String(MAX_DURATION_SEC),
        '-f',
        'f32le',
        '-',
      ],
      {
        encoding: 'buffer',
        maxBuffer: 32 * 1024 * 1024,
        timeout: 25000,
      },
    );

    const buf = stdout as unknown as Buffer;
    if (!buf || buf.length < 4) {
      throw new Error('Empty decoded audio stream');
    }

    const usableBytes = buf.length - (buf.length % 4);
    const out = new Float32Array(usableBytes / 4);
    for (let i = 0; i < out.length; i++) {
      const val = buf.readFloatLE(i * 4);
      out[i] = Number.isFinite(val) ? val : 0;
    }
    return out;
  } catch (err) {
    console.error('[VoxSense] ffmpeg decode error:', err instanceof Error ? err.message : String(err));
    throw new Error(
      'This audio file could not be decoded. Please upload a valid WAV, MP3, M4A, MP4, OGG, WEBM, FLAC, or AAC recording.',
    );
  }
}

/**
 * Encodes mono Float32Array samples into a standard 16-bit PCM WAV Buffer.
 */
export function encodePcmToWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Buffer {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * Iterative Radix-2 Cooley-Tukey FFT (in-place).
 * Length of re and im must be a power of 2.
 */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = step * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tr = wr * re[oddIdx] - wi * im[oddIdx];
        const ti = wr * im[oddIdx] + wi * re[oddIdx];
        re[oddIdx] = re[evenIdx] - tr;
        im[oddIdx] = im[evenIdx] - ti;
        re[evenIdx] += tr;
        im[evenIdx] += ti;
      }
    }
  }
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

let cachedMelFilters: { fftSize: number; sampleRate: number; filters: Float64Array[] } | null = null;

function getMelFilterbank(fftSize: number, sampleRate: number, numFilters = 26): Float64Array[] {
  if (
    cachedMelFilters &&
    cachedMelFilters.fftSize === fftSize &&
    cachedMelFilters.sampleRate === sampleRate &&
    cachedMelFilters.filters.length === numFilters
  ) {
    return cachedMelFilters.filters;
  }

  const numBins = fftSize / 2 + 1;
  const fMin = 80;
  const fMax = Math.min(7600, sampleRate / 2 - 100);
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(fMax);

  const binPoints: number[] = [];
  for (let i = 0; i < numFilters + 2; i++) {
    const mel = melMin + (i * (melMax - melMin)) / (numFilters + 1);
    const hz = melToHz(mel);
    binPoints.push(Math.floor(((fftSize + 1) * hz) / sampleRate));
  }

  const filters: Float64Array[] = [];
  for (let m = 1; m <= numFilters; m++) {
    const f = new Float64Array(numBins);
    const left = binPoints[m - 1];
    const center = binPoints[m];
    const right = binPoints[m + 1];

    if (center > left) {
      for (let k = left; k < center && k < numBins; k++) {
        f[k] = (k - left) / (center - left);
      }
    }
    if (right > center) {
      for (let k = center; k <= right && k < numBins; k++) {
        f[k] = (right - k) / (right - center);
      }
    }
    filters.push(f);
  }

  cachedMelFilters = { fftSize, sampleRate, filters };
  return filters;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

function stdDev(values: number[], avg?: number): number {
  if (values.length < 2) return 0;
  const m = avg ?? mean(values);
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / values.length);
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Computes YIN fundamental frequency and normalized autocorrelation peak (for HNR) on one frame.
 */
function yinPitchAndHarmonicity(
  frame: Float32Array,
  sampleRate: number,
  minF0 = 60,
  maxF0 = 400,
): { f0: number | null; hnrDb: number | null; cmndMin: number } {
  const halfLen = Math.floor(frame.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxF0));
  const maxTau = Math.min(halfLen - 2, Math.floor(sampleRate / minF0));
  if (maxTau <= minTau + 2) {
    return { f0: null, hnrDb: null, cmndMin: 1 };
  }

  const diff = new Float64Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = frame[i] - frame[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmnd = new Float64Array(maxTau + 1);
  cmnd[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmnd[tau] = runningSum > 1e-12 ? (diff[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.22;
  let bestTau = -1;
  let globalMin = Infinity;
  let globalMinTau = minTau;

  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmnd[tau] < globalMin) {
      globalMin = cmnd[tau];
      globalMinTau = tau;
    }
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau === -1) {
    if (globalMin < 0.34) {
      bestTau = globalMinTau;
    } else {
      return { f0: null, hnrDb: null, cmndMin: globalMin };
    }
  }

  // Parabolic interpolation around bestTau
  let refinedTau = bestTau;
  if (bestTau > minTau && bestTau < maxTau) {
    const s0 = cmnd[bestTau - 1];
    const s1 = cmnd[bestTau];
    const s2 = cmnd[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      refinedTau = bestTau + (s0 - s2) / denom;
    }
  }

  const f0 = sampleRate / refinedTau;
  if (!Number.isFinite(f0) || f0 < minF0 || f0 > maxF0) {
    return { f0: null, hnrDb: null, cmndMin: globalMin };
  }

  // Normalized autocorrelation at the detected period for HNR estimate
  const intTau = Math.round(refinedTau);
  let num = 0;
  let e1 = 0;
  let e2 = 0;
  for (let i = 0; i < halfLen; i++) {
    const a = frame[i];
    const b = frame[i + intTau];
    num += a * b;
    e1 += a * a;
    e2 += b * b;
  }
  const r = e1 > 1e-12 && e2 > 1e-12 ? Math.max(0.01, Math.min(0.996, num / Math.sqrt(e1 * e2))) : 0.01;
  const hnrDb = 10 * Math.log10(r / (1 - r));

  return { f0, hnrDb: Math.max(-5, Math.min(35, hnrDb)), cmndMin: cmnd[bestTau] };
}

/**
 * Normalizes audio DC offset and builds full acoustic feature payload.
 */
export function extractAcousticFeatures(
  rawSamples: Float32Array,
  sampleRate = SAMPLE_RATE,
  options?: { skipQualityGate?: boolean },
): AcousticFeatures {
  const n = rawSamples.length;
  const durationSec = n / sampleRate;

  // Remove DC offset and compute peak / clipping / global RMS
  let dcSum = 0;
  for (let i = 0; i < n; i++) dcSum += rawSamples[i];
  const dcOffset = n > 0 ? dcSum / n : 0;

  const samples = new Float32Array(n);
  let peak = 0;
  let rmsSumSq = 0;
  let clippedCount = 0;

  for (let i = 0; i < n; i++) {
    const v = rawSamples[i] - dcOffset;
    samples[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    if (abs >= 0.985) clippedCount++;
    rmsSumSq += v * v;
  }

  const globalRms = n > 0 ? Math.sqrt(rmsSumSq / n) : 0;
  const clippingRatio = n > 0 ? clippedCount / n : 0;

  // Waveform downsampling (~200 buckets)
  const waveBuckets = 200;
  const waveform: WaveformBucket[] = [];
  const stepWave = Math.max(1, Math.floor(n / waveBuckets));
  for (let b = 0; b < waveBuckets; b++) {
    const start = b * stepWave;
    if (start >= n) break;
    const end = Math.min(n, start + stepWave);
    let minV = 1;
    let maxV = -1;
    let sq = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      if (s < minV) minV = s;
      if (s > maxV) maxV = s;
      sq += s * s;
    }
    waveform.push({
      time: Number((start / sampleRate).toFixed(3)),
      min: Number(minV.toFixed(4)),
      max: Number(maxV.toFixed(4)),
      rms: Number(Math.sqrt(sq / Math.max(1, end - start)).toFixed(4)),
    });
  }

  // Short-time framing for energy / SNR / ZCR / Pitch
  const pitchFrameSize = 640; // 40 ms @ 16 kHz
  const pitchHop = 240; // 15 ms @ 16 kHz
  const frameRmsList: number[] = [];
  const frameZcrList: number[] = [];

  for (let start = 0; start + pitchFrameSize <= n; start += pitchHop) {
    let sq = 0;
    let zc = 0;
    for (let i = 0; i < pitchFrameSize; i++) {
      const s = samples[start + i];
      sq += s * s;
      if (i > 0) {
        const prev = samples[start + i - 1];
        if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zc++;
      }
    }
    frameRmsList.push(Math.sqrt(sq / pitchFrameSize));
    frameZcrList.push(zc / (pitchFrameSize - 1));
  }

  const sortedRms = [...frameRmsList].sort((a, b) => a - b);
  const noiseFloor = Math.max(1e-5, quantile(sortedRms, 0.12));
  const signalLevel = Math.max(1e-5, quantile(sortedRms, 0.85));
  const snrDb = Math.max(-5, Math.min(60, 20 * Math.log10(signalLevel / noiseFloor)));

  // Active energy threshold (dynamic relative to peak frame energy)
  const energyThreshold = Math.max(0.008, signalLevel * 0.22);

  // Extract normalized waveform for analysis (preserves relative dynamics)
  const normGain = peak > 1e-4 ? Math.min(10, 0.9 / peak) : 1;
  const normSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) normSamples[i] = samples[i] * normGain;

  const rawPitchPoints: { time: number; f0: number | null; hnrDb: number | null; rms: number; zcr: number; amp: number }[] = [];
  const activeZcr: number[] = [];
  const voicedHnr: number[] = [];

  // Limit pitch analysis density on very long clips for speed
  const maxFrames = 650;
  const totalPitchFrames = Math.max(1, Math.floor((n - pitchFrameSize) / pitchHop) + 1);
  const stride = Math.max(1, Math.ceil(totalPitchFrames / maxFrames));

  for (let idx = 0; idx < frameRmsList.length; idx += stride) {
    const start = idx * pitchHop;
    if (start + pitchFrameSize > n) break;
    const fRms = frameRmsList[idx];
    const fZcr = frameZcrList[idx];
    const time = start / sampleRate;

    if (fRms < energyThreshold) {
      rawPitchPoints.push({ time, f0: null, hnrDb: null, rms: fRms, zcr: fZcr, amp: 0 });
      continue;
    }

    activeZcr.push(fZcr);
    const frame = normSamples.subarray(start, start + pitchFrameSize);
    let maxAbs = 0;
    for (let i = 0; i < frame.length; i++) {
      const a = Math.abs(frame[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const { f0, hnrDb } = yinPitchAndHarmonicity(frame, sampleRate);
    if (f0 !== null && hnrDb !== null) {
      voicedHnr.push(hnrDb);
    }
    rawPitchPoints.push({ time, f0, hnrDb, rms: fRms, zcr: fZcr, amp: maxAbs });
  }

  // Median-filter isolated pitch outliers
  const smoothedF0: (number | null)[] = rawPitchPoints.map((pt, i) => {
    if (pt.f0 === null) return null;
    const neighbors: number[] = [];
    for (let k = Math.max(0, i - 1); k <= Math.min(rawPitchPoints.length - 1, i + 1); k++) {
      if (rawPitchPoints[k].f0 !== null) neighbors.push(rawPitchPoints[k].f0 as number);
    }
    if (neighbors.length < 2) {
      // Drop isolated single-frame spikes
      return null;
    }
    const med = median(neighbors);
    if (Math.abs(pt.f0 - med) / med > 0.35) return med;
    return pt.f0;
  });

  const voicedF0s: number[] = [];
  const pitchContour: PitchPoint[] = [];
  const contourStep = Math.max(1, Math.ceil(rawPitchPoints.length / 180));

  for (let i = 0; i < rawPitchPoints.length; i++) {
    const f = smoothedF0[i];
    if (f !== null) voicedF0s.push(f);
    if (i % contourStep === 0) {
      pitchContour.push({
        time: Number(rawPitchPoints[i].time.toFixed(2)),
        f0: f !== null ? Number(f.toFixed(1)) : null,
      });
    }
  }

  const voicedDurationSec =
    rawPitchPoints.length > 0 ? (voicedF0s.length / rawPitchPoints.length) * durationSec : 0;
  const voicedRatio = rawPitchPoints.length > 0 ? voicedF0s.length / rawPitchPoints.length : 0;

  const meanPitch = mean(voicedF0s);
  const medianPitch = median(voicedF0s);
  const pitchStd = stdDev(voicedF0s, meanPitch);
  const sortedF0 = [...voicedF0s].sort((a, b) => a - b);
  const minPitch = sortedF0.length > 0 ? quantile(sortedF0, 0.05) : 0;
  const maxPitch = sortedF0.length > 0 ? quantile(sortedF0, 0.95) : 0;

  // Jitter (local %) and Shimmer (local %) across consecutive voiced frames
  let jitterDiffSum = 0;
  let jitterPeriodSum = 0;
  let jitterPairs = 0;
  let shimmerDiffSum = 0;
  let shimmerAmpSum = 0;
  let shimmerPairs = 0;

  for (let i = 1; i < smoothedF0.length; i++) {
    const fPrev = smoothedF0[i - 1];
    const fCurr = smoothedF0[i];
    if (fPrev !== null && fCurr !== null) {
      const pPrev = 1 / fPrev;
      const pCurr = 1 / fCurr;
      const rel = Math.abs(pCurr - pPrev) / ((pCurr + pPrev) / 2);
      if (rel < 0.2) {
        jitterDiffSum += Math.abs(pCurr - pPrev);
        jitterPeriodSum += (pCurr + pPrev) / 2;
        jitterPairs++;
      }
      const aPrev = rawPitchPoints[i - 1].amp;
      const aCurr = rawPitchPoints[i].amp;
      if (aPrev > 0.01 && aCurr > 0.01) {
        shimmerDiffSum += Math.abs(aCurr - aPrev);
        shimmerAmpSum += (aCurr + aPrev) / 2;
        shimmerPairs++;
      }
    }
  }

  const jitterPercent = jitterPairs > 0 ? Math.min(10, (jitterDiffSum / jitterPeriodSum) * 100) : 0;
  const shimmerPercent = shimmerPairs > 0 ? Math.min(25, (shimmerDiffSum / shimmerAmpSum) * 100) : 0;
  const hnrDb = voicedHnr.length > 0 ? mean(voicedHnr) : 0;

  // Pre-emphasis + STFT Spectral Analysis & MFCCs
  const preEmp = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    preEmp[i] = i === 0 ? normSamples[0] : normSamples[i] - 0.97 * normSamples[i - 1];
  }

  const fftSize = 1024;
  const numBins = fftSize / 2 + 1;
  const specHop = 256;
  const hann = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const melFilters = getMelFilterbank(fftSize, sampleRate, 26);
  const numMfcc = 13;
  const mfccAccum = new Float64Array(numMfcc);
  const avgMag = new Float64Array(numBins);
  const centroidList: number[] = [];
  const bandwidthList: number[] = [];
  const rolloffList: number[] = [];
  const flatnessList: number[] = [];
  const rawSpecFrames: Float32Array[] = [];

  const totalSpecFrames = Math.max(1, Math.floor((n - fftSize) / specHop) + 1);
  const specStride = Math.max(1, Math.ceil(totalSpecFrames / 220));
  let activeSpecFrames = 0;

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const power = new Float64Array(numBins);
  const mag = new Float64Array(numBins);

  for (let start = 0; start + fftSize <= n; start += specHop * specStride) {
    let frameSq = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = normSamples[start + i];
      frameSq += s * s;
    }
    const fRms = Math.sqrt(frameSq / fftSize);

    for (let i = 0; i < fftSize; i++) {
      re[i] = preEmp[start + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);

    let magSum = 0;
    let powerSum = 0;
    let weightedFreq = 0;
    let logPowerSum = 0;

    for (let k = 0; k < numBins; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const m = Math.sqrt(p);
      power[k] = p;
      mag[k] = m;
      const freq = (k * sampleRate) / fftSize;
      magSum += m;
      powerSum += p;
      weightedFreq += freq * m;
      logPowerSum += Math.log(p + 1e-12);
    }

    // Store downsampled spectrogram column (0–4000 Hz, 48 bins)
    const specCol = new Float32Array(48);
    const maxBin4k = Math.min(numBins - 1, Math.floor((4000 * fftSize) / sampleRate));
    for (let b = 0; b < 48; b++) {
      const bStart = Math.floor((b * maxBin4k) / 48);
      const bEnd = Math.max(bStart + 1, Math.floor(((b + 1) * maxBin4k) / 48));
      let acc = 0;
      for (let k = bStart; k < bEnd; k++) acc += mag[k];
      specCol[b] = Math.log10(1 + acc / (bEnd - bStart));
    }
    rawSpecFrames.push(specCol);

    if (fRms < energyThreshold * normGain * 0.7) continue;

    activeSpecFrames++;
    for (let k = 0; k < numBins; k++) {
      avgMag[k] += mag[k];
    }

    if (magSum > 1e-9) {
      const centroid = weightedFreq / magSum;
      centroidList.push(centroid);

      let bwSq = 0;
      for (let k = 0; k < numBins; k++) {
        const freq = (k * sampleRate) / fftSize;
        const d = freq - centroid;
        bwSq += mag[k] * d * d;
      }
      bandwidthList.push(Math.sqrt(bwSq / magSum));

      let cumPow = 0;
      const rollTarget = powerSum * 0.85;
      let rolloff = 0;
      for (let k = 0; k < numBins; k++) {
        cumPow += power[k];
        if (cumPow >= rollTarget) {
          rolloff = (k * sampleRate) / fftSize;
          break;
        }
      }
      rolloffList.push(rolloff);

      const geomMean = Math.exp(logPowerSum / numBins);
      const arithMean = powerSum / numBins + 1e-12;
      flatnessList.push(Math.min(1, geomMean / arithMean));
    }

    // Mel filterbank energies + DCT-II -> MFCC 1..13
    const logMel = new Float64Array(melFilters.length);
    for (let m = 0; m < melFilters.length; m++) {
      const filter = melFilters[m];
      let e = 0;
      for (let k = 0; k < numBins; k++) {
        if (filter[k] > 0) e += filter[k] * power[k];
      }
      logMel[m] = Math.log(Math.max(e, 1e-10));
    }

    const M = melFilters.length;
    for (let c = 1; c <= numMfcc; c++) {
      let sum = 0;
      for (let m = 0; m < M; m++) {
        sum += logMel[m] * Math.cos((Math.PI * c * (m + 0.5)) / M);
      }
      mfccAccum[c - 1] += sum * Math.sqrt(2 / M);
    }
  }

  const mfcc: number[] = [];
  for (let c = 0; c < numMfcc; c++) {
    mfcc.push(Number((activeSpecFrames > 0 ? mfccAccum[c] / activeSpecFrames : 0).toFixed(4)));
  }

  // Average magnitude spectrum (0..4000 Hz, 80 points)
  const frequencySpectrum: SpectrumPoint[] = [];
  const specPoints = 80;
  const maxBin4k = Math.min(numBins - 1, Math.floor((4000 * fftSize) / sampleRate));
  let maxSpecMag = 1e-9;
  const binned: number[] = [];
  for (let p = 0; p < specPoints; p++) {
    const bStart = Math.floor((p * maxBin4k) / specPoints);
    const bEnd = Math.max(bStart + 1, Math.floor(((p + 1) * maxBin4k) / specPoints));
    let sum = 0;
    for (let k = bStart; k < bEnd; k++) sum += avgMag[k];
    const v = activeSpecFrames > 0 ? sum / ((bEnd - bStart) * activeSpecFrames) : 0;
    binned.push(v);
    if (v > maxSpecMag) maxSpecMag = v;
  }
  for (let p = 0; p < specPoints; p++) {
    const freq = Math.round((p * 4000) / specPoints);
    const db = Math.max(-72, Math.min(0, 20 * Math.log10(Math.max(1e-6, binned[p] / maxSpecMag))));
    frequencySpectrum.push({ freq, db: Number(db.toFixed(1)) });
  }

  // Normalize spectrogram to [0..1] and resample time to <= 64 cols
  const targetCols = Math.min(64, rawSpecFrames.length);
  let specGlobalMax = 1e-6;
  for (const col of rawSpecFrames) {
    for (let b = 0; b < col.length; b++) {
      if (col[b] > specGlobalMax) specGlobalMax = col[b];
    }
  }
  const spectrogram: number[][] = [];
  for (let c = 0; c < targetCols; c++) {
    const srcIdx = Math.floor((c * rawSpecFrames.length) / Math.max(1, targetCols));
    const col = rawSpecFrames[srcIdx];
    const row: number[] = [];
    for (let b = 0; b < col.length; b++) {
      row.push(Number(Math.min(1, col[b] / specGlobalMax).toFixed(3)));
    }
    spectrogram.push(row);
  }

  const spectralCentroid = mean(centroidList);
  const spectralBandwidth = mean(bandwidthList);
  const spectralRolloff = mean(rolloffList);
  const spectralFlatness = mean(flatnessList);
  const zcr = activeZcr.length > 0 ? mean(activeZcr) : mean(frameZcrList);
  const intensityDb = Math.max(-80, Math.min(0, 20 * Math.log10(Math.max(1e-5, globalRms))));
  const peakDb = Math.max(-80, Math.min(0, 20 * Math.log10(Math.max(1e-5, peak))));

  // Audio Quality Gate (combines frame-energy SNR with harmonic-to-noise ratio for continuous speech)
  const effectiveSnrDb = hnrDb > 0 ? Math.max(snrDb, hnrDb + 2) : snrDb;
  let qualityStatus: QualityStatus = 'optimal';
  let qualityMessage = 'Clear speech signal detected with strong harmonicity and minimal background noise.';

  if (!options?.skipQualityGate) {
    if (durationSec < 0.6) {
      qualityStatus = 'rejected';
      qualityMessage = `Recording is too short (${durationSec.toFixed(2)}s). Please provide at least 1 second of clear speech.`;
    } else if (peak < 0.008 || globalRms < 0.002) {
      qualityStatus = 'rejected';
      qualityMessage = 'Audio appears nearly silent. Check your microphone input level or upload a louder recording.';
    } else if (voicedDurationSec < 0.28 || voicedRatio < 0.1 || voicedF0s.length < 5) {
      qualityStatus = 'rejected';
      qualityMessage = 'Insufficient voiced human speech detected. Avoid whispering, pure silence, or instrumental tracks.';
    } else if (snrDb < 6.0 && hnrDb < 4.0) {
      qualityStatus = 'rejected';
      qualityMessage = `Background noise is too high (estimated SNR ${snrDb.toFixed(1)} dB, HNR ${hnrDb.toFixed(1)} dB). Please re-record in a quieter room.`;
    } else if (clippingRatio > 0.2) {
      qualityStatus = 'rejected';
      qualityMessage = `Severe audio clipping detected (${(clippingRatio * 100).toFixed(1)}% saturated). Lower microphone gain and try again.`;
    } else if (clippingRatio > 0.04) {
      qualityStatus = 'warning_clipping';
      qualityMessage = `Minor clipping detected (${(clippingRatio * 100).toFixed(1)}%). Prediction is available, though a cleaner take may improve accuracy.`;
    } else if (effectiveSnrDb < 10.5 || voicedDurationSec < 0.65) {
      qualityStatus = 'warning_noisy';
      qualityMessage = 'Moderate noise or short voiced segment detected. Consider a slightly longer, clearer recording for best reliability.';
    } else if (effectiveSnrDb < 14.5 || voicedRatio < 0.3) {
      qualityStatus = 'acceptable';
      qualityMessage = 'Acceptable speech quality with light ambient sound. Ready for classification.';
    }
  }

  const featureVector = [
    meanPitch,
    medianPitch,
    pitchStd,
    jitterPercent,
    shimmerPercent,
    hnrDb,
    spectralCentroid,
    spectralBandwidth,
    spectralRolloff,
    spectralFlatness,
    zcr,
    globalRms,
    ...mfcc,
  ];

  return {
    durationSec: Number(durationSec.toFixed(2)),
    sampleRate,
    voicedDurationSec: Number(voicedDurationSec.toFixed(2)),
    voicedRatio: Number(voicedRatio.toFixed(3)),
    snrDb: Number(snrDb.toFixed(1)),
    clippingRatio: Number(clippingRatio.toFixed(4)),
    meanPitch: Number(meanPitch.toFixed(1)),
    medianPitch: Number(medianPitch.toFixed(1)),
    minPitch: Number(minPitch.toFixed(1)),
    maxPitch: Number(maxPitch.toFixed(1)),
    pitchStd: Number(pitchStd.toFixed(1)),
    jitterPercent: Number(jitterPercent.toFixed(3)),
    shimmerPercent: Number(shimmerPercent.toFixed(3)),
    hnrDb: Number(hnrDb.toFixed(2)),
    spectralCentroid: Number(spectralCentroid.toFixed(1)),
    spectralBandwidth: Number(spectralBandwidth.toFixed(1)),
    spectralRolloff: Number(spectralRolloff.toFixed(1)),
    spectralFlatness: Number(spectralFlatness.toFixed(4)),
    zcr: Number(zcr.toFixed(4)),
    rmsEnergy: Number(globalRms.toFixed(4)),
    intensityDb: Number(intensityDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    mfcc,
    featureVector,
    waveform,
    pitchContour,
    frequencySpectrum,
    spectrogram,
    qualityStatus,
    qualityMessage,
  };
}
