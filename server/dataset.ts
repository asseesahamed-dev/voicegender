import { SAMPLE_RATE, encodePcmToWav } from './dsp.ts';

export interface VoiceSynthesisParams {
  baseF0: number;
  pitchDrift: number;
  vibratoHz: number;
  vibratoDepth: number;
  formantScale: number;
  jitterAmount: number;
  shimmerAmount: number;
  breathNoise: number;
  ambientNoise: number;
  durationSec: number;
  openQuotient: number;
  seed: number;
}

export interface LabeledSyntheticSample {
  id: string;
  label: 0 | 1; // 0 = Male, 1 = Female
  samples: Float32Array;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Peterson & Barney approximate adult average formant frequencies (F1, F2, F3, F4) in Hz
const VOWEL_FORMANTS: [number, number, number, number][] = [
  [730, 1090, 2440, 3400], // /a/
  [530, 1840, 2480, 3450], // /e/
  [270, 2290, 3010, 3600], // /i/
  [570, 840, 2410, 3350], // /o/
  [300, 870, 2240, 3300], // /u/
];

interface ResonatorState {
  y1: number;
  y2: number;
}

/**
 * Applies a 2-pole resonant bandpass formant filter (Klatt-style cascade).
 */
function applyResonator(
  x: number,
  freq: number,
  bandwidth: number,
  sampleRate: number,
  state: ResonatorState,
): number {
  const safeFreq = Math.min(sampleRate * 0.45, Math.max(80, freq));
  const r = Math.exp((-Math.PI * bandwidth) / sampleRate);
  const c = -(r * r);
  const b = 2 * r * Math.cos((2 * Math.PI * safeFreq) / sampleRate);
  const a = 1 - b - c;
  const y = a * x + b * state.y1 + c * state.y2;
  state.y2 = state.y1;
  state.y1 = y;
  return y;
}

/**
 * Rosenberg glottal pulse wave (models physiological vocal fold airflow).
 */
function rosenbergPulse(phase: number, openQuotient: number): number {
  const oq = Math.max(0.4, Math.min(0.8, openQuotient));
  const tOpen = oq * 0.68;
  if (phase < tOpen) {
    return 0.5 * (1 - Math.cos((Math.PI * phase) / tOpen));
  }
  if (phase < oq) {
    return Math.cos((Math.PI * (phase - tOpen)) / (2 * (oq - tOpen)));
  }
  return 0;
}

/**
 * Synthesizes a physically modeled human vowel-sequence utterance using
 * a Rosenberg glottal excitation source and cascaded 4-formant vocal tract filters.
 */
export function synthesizeVoice(params: VoiceSynthesisParams): Float32Array {
  const rng = mulberry32(params.seed);
  const n = Math.floor(params.durationSec * SAMPLE_RATE);
  const out = new Float32Array(n);

  const states: ResonatorState[] = [
    { y1: 0, y2: 0 },
    { y1: 0, y2: 0 },
    { y1: 0, y2: 0 },
    { y1: 0, y2: 0 },
  ];

  // Pick 3 random vowels for smooth formant transitions
  const seq = [
    VOWEL_FORMANTS[Math.floor(rng() * VOWEL_FORMANTS.length)],
    VOWEL_FORMANTS[Math.floor(rng() * VOWEL_FORMANTS.length)],
    VOWEL_FORMANTS[Math.floor(rng() * VOWEL_FORMANTS.length)],
  ];

  let phase = 0;
  let jitterOffset = 0;
  let shimmerMult = 1;
  let prevPulse = 0;
  let prevOut = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / params.durationSec;

    // Gentle prosodic pitch declination + vibrato
    const contour =
      1 +
      params.pitchDrift * (0.5 - progress) +
      params.vibratoDepth * Math.sin(2 * Math.PI * params.vibratoHz * t);
    const instF0 = Math.max(65, Math.min(360, params.baseF0 * contour * (1 + jitterOffset)));

    phase += instF0 / SAMPLE_RATE;
    if (phase >= 1) {
      phase -= 1;
      jitterOffset = randNormal(rng) * params.jitterAmount;
      shimmerMult = Math.max(0.75, Math.min(1.25, 1 + randNormal(rng) * params.shimmerAmount));
    }

    // Glottal airflow derivative (adds natural spectral tilt)
    const rawPulse = rosenbergPulse(phase, params.openQuotient) * shimmerMult;
    const glottal = rawPulse - 0.94 * prevPulse;
    prevPulse = rawPulse;

    // Aspiration / breath noise
    const breath = randNormal(rng) * params.breathNoise;
    const excitation = glottal + breath;

    // Smooth vowel formant interpolation
    const segPos = progress * (seq.length - 1);
    const idx0 = Math.min(seq.length - 2, Math.floor(segPos));
    const frac = segPos - idx0;
    const v0 = seq[idx0];
    const v1 = seq[idx0 + 1];

    const f1 = (v0[0] + (v1[0] - v0[0]) * frac) * params.formantScale;
    const f2 = (v0[1] + (v1[1] - v0[1]) * frac) * params.formantScale;
    const f3 = (v0[2] + (v1[2] - v0[2]) * frac) * params.formantScale;
    const f4 = (v0[3] + (v1[3] - v0[3]) * frac) * params.formantScale;

    let y = excitation;
    y = applyResonator(y, f1, 80 + f1 * 0.04, SAMPLE_RATE, states[0]);
    y = applyResonator(y, f2, 100 + f2 * 0.045, SAMPLE_RATE, states[1]);
    y = applyResonator(y, f3, 130 + f3 * 0.05, SAMPLE_RATE, states[2]);
    y = applyResonator(y, f4, 190 + f4 * 0.05, SAMPLE_RATE, states[3]);

    // Natural syllable amplitude envelope with brief fade in/out
    const fadeIn = Math.min(1, t / 0.08);
    const fadeOut = Math.min(1, (params.durationSec - t) / 0.1);
    const syllable = 0.72 + 0.28 * Math.sin(2 * Math.PI * 1.9 * t + params.seed);
    const env = fadeIn * fadeOut * syllable;

    // Slight lip radiation filter & ambient room noise
    const radiated = (y - 0.15 * prevOut) * env;
    prevOut = y;
    out[i] = radiated + randNormal(rng) * params.ambientNoise;
  }

  // Normalize peak to ~0.68
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const scale = 0.68 / peak;
  for (let i = 0; i < n; i++) {
    out[i] = Math.max(-0.98, Math.min(0.98, out[i] * scale));
  }

  return out;
}

/**
 * Generates a balanced, realistic labeled acoustic corpus (120 Male, 120 Female)
 * with overlapping tenor/contralto pitch and formant ranges so ML models learn
 * multi-dimensional acoustic representations instead of trivial pitch cutoffs.
 */
export function generateTrainingCorpus(perClass = 120, baseSeed = 202604): LabeledSyntheticSample[] {
  const rng = mulberry32(baseSeed);
  const samples: LabeledSyntheticSample[] = [];

  for (let i = 0; i < perClass; i++) {
    // Male acoustic distribution (F0 ~ 82–175 Hz, mean ~119 Hz; vocal tract scale ~ 0.90–1.09)
    const maleF0 = Math.max(82, Math.min(176, 119 + randNormal(rng) * 21));
    const maleScale = Math.max(0.88, Math.min(1.10, 0.99 + randNormal(rng) * 0.055));
    samples.push({
      id: `syn-m-${i + 1}`,
      label: 0,
      samples: synthesizeVoice({
        baseF0: maleF0,
        pitchDrift: (rng() - 0.3) * 0.14,
        vibratoHz: 4.5 + rng() * 2.0,
        vibratoDepth: 0.008 + rng() * 0.022,
        formantScale: maleScale,
        jitterAmount: 0.003 + rng() * 0.014,
        shimmerAmount: 0.015 + rng() * 0.05,
        breathNoise: 0.004 + rng() * 0.022,
        ambientNoise: 0.001 + rng() * 0.008,
        durationSec: 1.5,
        openQuotient: 0.48 + rng() * 0.12,
        seed: baseSeed + i * 17 + 1,
      }),
    });

    // Female acoustic distribution (F0 ~ 154–275 Hz, mean ~213 Hz; vocal tract scale ~ 1.08–1.30)
    const femaleF0 = Math.max(152, Math.min(278, 213 + randNormal(rng) * 24));
    const femaleScale = Math.max(1.07, Math.min(1.31, 1.18 + randNormal(rng) * 0.058));
    samples.push({
      id: `syn-f-${i + 1}`,
      label: 1,
      samples: synthesizeVoice({
        baseF0: femaleF0,
        pitchDrift: (rng() - 0.25) * 0.18,
        vibratoHz: 5.0 + rng() * 2.2,
        vibratoDepth: 0.01 + rng() * 0.026,
        formantScale: femaleScale,
        jitterAmount: 0.002 + rng() * 0.011,
        shimmerAmount: 0.012 + rng() * 0.042,
        breathNoise: 0.008 + rng() * 0.028,
        ambientNoise: 0.001 + rng() * 0.008,
        durationSec: 1.5,
        openQuotient: 0.56 + rng() * 0.16,
        seed: baseSeed + i * 17 + 9001,
      }),
    });
  }

  return samples;
}

/**
 * Generates real downloadable/playable sample WAV buffers for quick verification.
 */
export function generateDemoSampleWav(kind: 'male' | 'female' | 'ambiguous' | 'noisy'): {
  wav: Buffer;
  filename: string;
} {
  if (kind === 'male') {
    const pcm = synthesizeVoice({
      baseF0: 112,
      pitchDrift: 0.1,
      vibratoHz: 5.1,
      vibratoDepth: 0.014,
      formantScale: 0.96,
      jitterAmount: 0.005,
      shimmerAmount: 0.025,
      breathNoise: 0.008,
      ambientNoise: 0.002,
      durationSec: 2.8,
      openQuotient: 0.52,
      seed: 1011,
    });
    return { wav: encodePcmToWav(pcm), filename: 'sample_male_baritone.wav' };
  }
  if (kind === 'female') {
    const pcm = synthesizeVoice({
      baseF0: 218,
      pitchDrift: 0.14,
      vibratoHz: 5.6,
      vibratoDepth: 0.018,
      formantScale: 1.2,
      jitterAmount: 0.004,
      shimmerAmount: 0.02,
      breathNoise: 0.014,
      ambientNoise: 0.002,
      durationSec: 2.8,
      openQuotient: 0.62,
      seed: 2022,
    });
    return { wav: encodePcmToWav(pcm), filename: 'sample_female_mezzo.wav' };
  }
  if (kind === 'ambiguous') {
    const pcm = synthesizeVoice({
      baseF0: 162,
      pitchDrift: 0.11,
      vibratoHz: 5.3,
      vibratoDepth: 0.015,
      formantScale: 1.09,
      jitterAmount: 0.006,
      shimmerAmount: 0.028,
      breathNoise: 0.012,
      ambientNoise: 0.003,
      durationSec: 2.8,
      openQuotient: 0.57,
      seed: 3033,
    });
    return { wav: encodePcmToWav(pcm), filename: 'sample_borderline_range.wav' };
  }
  // Noisy test clip to demonstrate quality gate rejection
  const rng = mulberry32(4044);
  const n = Math.floor(1.8 * SAMPLE_RATE);
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    noise[i] = (rng() * 2 - 1) * 0.45;
  }
  return { wav: encodePcmToWav(noise), filename: 'sample_noisy_rejected.wav' };
}
