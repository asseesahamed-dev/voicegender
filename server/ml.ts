import fs from 'node:fs';
import path from 'node:path';
import type {
  AcousticFeatures,
  GenderLabel,
  ModelMetrics,
  ModelSummary,
  ModelVote,
  PredictionResult,
} from '../src/types.ts';
import { FEATURE_METADATA, FEATURE_NAMES, SAMPLE_RATE, extractAcousticFeatures } from './dsp.ts';
import { generateTrainingCorpus } from './dataset.ts';

interface CustomTrainingRecord {
  id: string;
  label: 0 | 1;
  featureVector: number[];
  addedAt: string;
  filename: string;
}

interface TreeNode {
  leaf: boolean;
  probFemale: number;
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

interface TrainedArtifact {
  version: number;
  summary: ModelSummary;
  scalerMean: number[];
  scalerStd: number[];
  maleCentroidZ: number[];
  femaleCentroidZ: number[];
  randomForest: TreeNode[];
  plattA: number;
  plattB: number;
  logisticWeights: number[];
  logisticBias: number;
  svmSupportVectors: number[][];
  svmAlphas: number[];
  svmLabels: number[];
  svmBias: number;
  svmGamma: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const MODEL_PATH = path.join(DATA_DIR, 'trained_model.json');
const CUSTOM_SAMPLES_PATH = path.join(DATA_DIR, 'custom_samples.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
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

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// --- StandardScaler (fit strictly on training fold) ---
function fitScaler(X: number[][]): { mean: number[]; std: number[] } {
  const d = X[0].length;
  const mean = new Array<number>(d).fill(0);
  const std = new Array<number>(d).fill(0);
  const n = X.length;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) mean[j] += X[i][j];
  }
  for (let j = 0; j < d; j++) mean[j] /= n;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) {
      const diff = X[i][j] - mean[j];
      std[j] += diff * diff;
    }
  }
  for (let j = 0; j < d; j++) {
    const s = Math.sqrt(std[j] / n);
    std[j] = s > 1e-6 ? s : 1;
  }
  return { mean, std };
}

function transformX(X: number[][], mean: number[], std: number[]): number[][] {
  return X.map((row) => row.map((v, j) => (v - mean[j]) / std[j]));
}

function transformOne(x: number[], mean: number[], std: number[]): number[] {
  return x.map((v, j) => (v - mean[j]) / std[j]);
}

// --- Random Forest Classifier ---
function giniImpurity(n0: number, n1: number): number {
  const tot = n0 + n1;
  if (tot === 0) return 0;
  const p0 = n0 / tot;
  const p1 = n1 / tot;
  return 1 - p0 * p0 - p1 * p1;
}

function buildTree(
  X: number[][],
  y: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minLeaf: number,
  rng: () => number,
  importanceAccum: number[],
): TreeNode {
  let count1 = 0;
  for (const idx of indices) count1 += y[idx];
  const count0 = indices.length - count1;
  const probFemale = indices.length > 0 ? count1 / indices.length : 0.5;

  if (depth >= maxDepth || count0 === 0 || count1 === 0 || indices.length <= minLeaf * 2) {
    return { leaf: true, probFemale };
  }

  const numFeatures = X[0].length;
  const parentGini = giniImpurity(count0, count1);
  const tryCount = Math.max(3, Math.floor(Math.sqrt(numFeatures)));

  // Pick random feature subset
  const featureOrder: number[] = [];
  for (let j = 0; j < numFeatures; j++) featureOrder.push(j);
  const candidateFeatures = shuffle(featureOrder, rng).slice(0, tryCount);

  let bestGain = 1e-6;
  let bestFeature = -1;
  let bestThreshold = 0;

  for (const fIdx of candidateFeatures) {
    const vals = indices.map((i) => X[i][fIdx]).sort((a, b) => a - b);
    // Test up to 16 evenly spaced quantile thresholds for speed and regularization
    const steps = Math.min(16, vals.length - 1);
    for (let s = 1; s <= steps; s++) {
      const qIdx = Math.floor((s * (vals.length - 1)) / (steps + 1));
      const thr = vals[qIdx];
      let l0 = 0;
      let l1 = 0;
      for (const idx of indices) {
        if (X[idx][fIdx] <= thr) {
          if (y[idx] === 1) l1++;
          else l0++;
        }
      }
      const lTot = l0 + l1;
      const rTot = indices.length - lTot;
      if (lTot < minLeaf || rTot < minLeaf) continue;
      const r0 = count0 - l0;
      const r1 = count1 - l1;
      const weightedGini = (lTot * giniImpurity(l0, l1) + rTot * giniImpurity(r0, r1)) / indices.length;
      const gain = parentGini - weightedGini;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = thr;
      }
    }
  }

  if (bestFeature === -1) {
    return { leaf: true, probFemale };
  }

  const leftIdx: number[] = [];
  const rightIdx: number[] = [];
  for (const idx of indices) {
    if (X[idx][bestFeature] <= bestThreshold) leftIdx.push(idx);
    else rightIdx.push(idx);
  }

  if (leftIdx.length < minLeaf || rightIdx.length < minLeaf) {
    return { leaf: true, probFemale };
  }

  importanceAccum[bestFeature] += bestGain * indices.length;

  return {
    leaf: false,
    probFemale,
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildTree(X, y, leftIdx, depth + 1, maxDepth, minLeaf, rng, importanceAccum),
    right: buildTree(X, y, rightIdx, depth + 1, maxDepth, minLeaf, rng, importanceAccum),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  let curr = node;
  while (!curr.leaf && curr.featureIndex !== undefined && curr.threshold !== undefined) {
    if (x[curr.featureIndex] <= curr.threshold) {
      curr = curr.left ?? curr;
    } else {
      curr = curr.right ?? curr;
    }
  }
  return curr.probFemale;
}

function trainRandomForest(
  X: number[][],
  y: number[],
  numTrees = 65,
  maxDepth = 8,
  minLeaf = 3,
  seed = 42,
): { trees: TreeNode[]; importances: number[]; oobProb: number[] } {
  const rng = mulberry32(seed);
  const n = X.length;
  const d = X[0].length;
  const trees: TreeNode[] = [];
  const importanceAccum = new Array<number>(d).fill(0);
  const oobSum = new Array<number>(n).fill(0);
  const oobCount = new Array<number>(n).fill(0);

  for (let t = 0; t < numTrees; t++) {
    const inBag = new Uint8Array(n);
    const bootstrapIdx: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n);
      bootstrapIdx.push(idx);
      inBag[idx] = 1;
    }
    const tree = buildTree(X, y, bootstrapIdx, 0, maxDepth, minLeaf, rng, importanceAccum);
    trees.push(tree);

    // Out-of-bag prediction for leak-free Platt calibration
    for (let i = 0; i < n; i++) {
      if (inBag[i] === 0) {
        oobSum[i] += predictTree(tree, X[i]);
        oobCount[i] += 1;
      }
    }
  }

  const totalImp = importanceAccum.reduce((a, b) => a + b, 0) || 1;
  const importances = importanceAccum.map((v) => v / totalImp);
  const oobProb = oobSum.map((s, i) => (oobCount[i] > 0 ? s / oobCount[i] : 0.5));
  return { trees, importances, oobProb };
}

function predictForestRaw(trees: TreeNode[], x: number[]): number {
  let sum = 0;
  for (let i = 0; i < trees.length; i++) {
    sum += predictTree(trees[i], x);
  }
  return sum / Math.max(1, trees.length);
}

// --- Platt Calibration (on OOB probabilities to avoid overfitting) ---
function fitPlattScaling(rawProbs: number[], y: number[]): { a: number; b: number } {
  // Convert probability [0,1] to clamped logit
  const logits = rawProbs.map((p) => {
    const c = Math.max(0.02, Math.min(0.98, p));
    return Math.log(c / (1 - c));
  });

  // Target smoothing per Platt (1999)
  const nPos = y.filter((v) => v === 1).length;
  const nNeg = y.length - nPos;
  const tPos = (nPos + 1) / (nPos + 2);
  const tNeg = 1 / (nNeg + 2);
  const targets = y.map((v) => (v === 1 ? tPos : tNeg));

  let a = 1.0;
  let b = 0.0;
  const lr = 0.05;
  for (let iter = 0; iter < 500; iter++) {
    let gradA = 0;
    let gradB = 0;
    for (let i = 0; i < logits.length; i++) {
      const pred = sigmoid(a * logits[i] + b);
      const err = pred - targets[i];
      gradA += err * logits[i];
      gradB += err;
    }
    a -= (lr * (gradA + 0.05 * (a - 1))) / logits.length;
    b -= (lr * (gradB + 0.05 * b)) / logits.length;
    a = Math.max(0.3, Math.min(3.5, a));
  }
  return { a: Number(a.toFixed(4)), b: Number(b.toFixed(4)) };
}

function applyPlatt(rawProb: number, a: number, b: number): number {
  const c = Math.max(0.015, Math.min(0.985, rawProb));
  const logit = Math.log(c / (1 - c));
  return sigmoid(a * logit + b);
}

// --- L2-Regularized Logistic Regression ---
function trainLogisticRegression(
  X: number[][],
  y: number[],
  lr = 0.12,
  reg = 0.08,
  epochs = 450,
): { weights: number[]; bias: number } {
  const n = X.length;
  const d = X[0].length;
  const w = new Array<number>(d).fill(0);
  let b = 0;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array<number>(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const err = sigmoid(z) - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) gradW[j] += err * X[i][j];
    }
    b -= (lr * gradB) / n;
    for (let j = 0; j < d; j++) {
      w[j] -= lr * (gradW[j] / n + (reg / n) * w[j]);
    }
  }
  return { weights: w, bias: b };
}

function predictLogistic(weights: number[], bias: number, x: number[]): number {
  let z = bias;
  for (let j = 0; j < weights.length; j++) z += weights[j] * x[j];
  return sigmoid(z);
}

// --- RBF Kernel SVM (Simplified SMO) ---
function rbfKernel(a: number[], b: number[], gamma: number): number {
  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sumSq += d * d;
  }
  return Math.exp(-gamma * sumSq);
}

function trainRbfSvm(
  X: number[][],
  yBinary: number[],
  C = 1.6,
  gamma = 0.04,
): { supportVectors: number[][]; alphas: number[]; labels: number[]; bias: number; gamma: number } {
  const n = X.length;
  const y = yBinary.map((v) => (v === 1 ? 1 : -1));
  const alphas = new Array<number>(n).fill(0);
  let b = 0;

  // Precompute kernel matrix
  const K: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    K[i][i] = 1;
    for (let j = i + 1; j < n; j++) {
      const val = rbfKernel(X[i], X[j], gamma);
      K[i][j] = val;
      K[j][i] = val;
    }
  }

  const rng = mulberry32(9191);
  const tol = 1e-3;
  const maxPasses = 12;
  let passes = 0;

  while (passes < maxPasses) {
    let changed = 0;
    for (let i = 0; i < n; i++) {
      let fi = b;
      for (let k = 0; k < n; k++) fi += alphas[k] * y[k] * K[k][i];
      const Ei = fi - y[i];

      if ((y[i] * Ei < -tol && alphas[i] < C) || (y[i] * Ei > tol && alphas[i] > 0)) {
        let j = Math.floor(rng() * (n - 1));
        if (j >= i) j++;

        let fj = b;
        for (let k = 0; k < n; k++) fj += alphas[k] * y[k] * K[k][j];
        const Ej = fj - y[j];

        const aiOld = alphas[i];
        const ajOld = alphas[j];

        let L = 0;
        let H = C;
        if (y[i] !== y[j]) {
          L = Math.max(0, ajOld - aiOld);
          H = Math.min(C, C + ajOld - aiOld);
        } else {
          L = Math.max(0, aiOld + ajOld - C);
          H = Math.min(C, aiOld + ajOld);
        }
        if (Math.abs(L - H) < 1e-6) continue;

        const eta = 2 * K[i][j] - K[i][i] - K[j][j];
        if (eta >= -1e-6) continue;

        alphas[j] = ajOld - (y[j] * (Ei - Ej)) / eta;
        alphas[j] = Math.max(L, Math.min(H, alphas[j]));
        if (Math.abs(alphas[j] - ajOld) < 1e-5) continue;

        alphas[i] = aiOld + y[i] * y[j] * (ajOld - alphas[j]);

        const b1 = b - Ei - y[i] * (alphas[i] - aiOld) * K[i][i] - y[j] * (alphas[j] - ajOld) * K[i][j];
        const b2 = b - Ej - y[i] * (alphas[i] - aiOld) * K[i][j] - y[j] * (alphas[j] - ajOld) * K[j][j];
        if (alphas[i] > 0 && alphas[i] < C) b = b1;
        else if (alphas[j] > 0 && alphas[j] < C) b = b2;
        else b = (b1 + b2) / 2;

        changed++;
      }
    }
    if (changed === 0) passes++;
    else passes = 0;
  }

  const supportVectors: number[][] = [];
  const svAlphas: number[] = [];
  const svLabels: number[] = [];
  for (let i = 0; i < n; i++) {
    if (alphas[i] > 1e-4) {
      supportVectors.push(X[i]);
      svAlphas.push(alphas[i]);
      svLabels.push(y[i]);
    }
  }

  return { supportVectors, alphas: svAlphas, labels: svLabels, bias: b, gamma };
}

function predictSvmProb(
  sv: number[][],
  alphas: number[],
  labels: number[],
  bias: number,
  gamma: number,
  x: number[],
): number {
  let decision = bias;
  for (let i = 0; i < sv.length; i++) {
    decision += alphas[i] * labels[i] * rbfKernel(sv[i], x, gamma);
  }
  return sigmoid(decision * 2.1);
}

// --- Evaluation Metrics ---
function evaluateBinaryModel(
  name: string,
  algorithm: string,
  isPrimary: boolean,
  yTrue: number[],
  probs: number[],
): ModelMetrics {
  let tn = 0;
  let fp = 0;
  let fn = 0;
  let tp = 0;
  let brierSum = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const pred = probs[i] >= 0.5 ? 1 : 0;
    const truth = yTrue[i];
    if (truth === 0 && pred === 0) tn++;
    else if (truth === 0 && pred === 1) fp++;
    else if (truth === 1 && pred === 0) fn++;
    else tp++;
    const diff = probs[i] - truth;
    brierSum += diff * diff;
  }

  const n = yTrue.length || 1;
  const accuracy = (tn + tp) / n;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const brierScore = brierSum / n;

  // ROC-AUC via Mann-Whitney U statistic
  const pos: number[] = [];
  const neg: number[] = [];
  for (let i = 0; i < yTrue.length; i++) {
    if (yTrue[i] === 1) pos.push(probs[i]);
    else neg.push(probs[i]);
  }
  let wins = 0;
  for (const p of pos) {
    for (const q of neg) {
      if (p > q) wins += 1;
      else if (p === q) wins += 0.5;
    }
  }
  const rocAuc = pos.length > 0 && neg.length > 0 ? wins / (pos.length * neg.length) : 0.5;

  return {
    name,
    algorithm,
    accuracy: Number((accuracy * 100).toFixed(1)),
    precision: Number((precision * 100).toFixed(1)),
    recall: Number((recall * 100).toFixed(1)),
    f1Score: Number((f1Score * 100).toFixed(1)),
    rocAuc: Number(rocAuc.toFixed(3)),
    brierScore: Number(brierScore.toFixed(4)),
    confusionMatrix: [
      [tn, fp],
      [fn, tp],
    ],
    isPrimary,
  };
}

let activeModel: TrainedArtifact | null = null;

export function loadCustomSamples(): CustomTrainingRecord[] {
  try {
    if (!fs.existsSync(CUSTOM_SAMPLES_PATH)) return [];
    const raw = JSON.parse(fs.readFileSync(CUSTOM_SAMPLES_PATH, 'utf-8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCustomSample(record: CustomTrainingRecord): void {
  ensureDataDir();
  const list = loadCustomSamples();
  list.push(record);
  const tmp = `${CUSTOM_SAMPLES_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(tmp, CUSTOM_SAMPLES_PATH);
}

export function clearCustomSamples(): void {
  ensureDataDir();
  if (fs.existsSync(CUSTOM_SAMPLES_PATH)) {
    fs.unlinkSync(CUSTOM_SAMPLES_PATH);
  }
}

/**
 * Generates labeled acoustic training corpus, extracts features with the identical
 * DSP pipeline, performs a stratified 75/25 split (zero leakage), trains Random Forest,
 * RBF-SVM, and Logistic Regression, calibrates probabilities via Platt scaling on OOB
 * predictions, evaluates on held-out test samples, and persists to disk.
 */
export function trainAndPersistModel(): TrainedArtifact {
  ensureDataDir();
  const corpus = generateTrainingCorpus(120, 202604);
  const custom = loadCustomSamples();

  const maleRows: number[][] = [];
  const femaleRows: number[][] = [];

  for (const sample of corpus) {
    const feats = extractAcousticFeatures(sample.samples, SAMPLE_RATE, { skipQualityGate: true });
    if (sample.label === 0) maleRows.push(feats.featureVector);
    else femaleRows.push(feats.featureVector);
  }

  for (const c of custom) {
    if (c.featureVector.length === FEATURE_NAMES.length) {
      if (c.label === 0) maleRows.push(c.featureVector);
      else femaleRows.push(c.featureVector);
    }
  }

  // Stratified 75/25 train/test split
  const rng = mulberry32(7331);
  const mShuf = shuffle(maleRows, rng);
  const fShuf = shuffle(femaleRows, rng);

  const mTrainCount = Math.floor(mShuf.length * 0.75);
  const fTrainCount = Math.floor(fShuf.length * 0.75);

  const XTrainRaw = [...mShuf.slice(0, mTrainCount), ...fShuf.slice(0, fTrainCount)];
  const yTrain = [...new Array(mTrainCount).fill(0), ...new Array(fTrainCount).fill(1)];

  const XTestRaw = [...mShuf.slice(mTrainCount), ...fShuf.slice(fTrainCount)];
  const yTest = [
    ...new Array(mShuf.length - mTrainCount).fill(0),
    ...new Array(fShuf.length - fTrainCount).fill(1),
  ];

  // Fit scaler ONLY on training split
  const scaler = fitScaler(XTrainRaw);
  const XTrain = transformX(XTrainRaw, scaler.mean, scaler.std);
  const XTest = transformX(XTestRaw, scaler.mean, scaler.std);

  // Compute class centroids in standardized space for feature contribution explanations
  const d = FEATURE_NAMES.length;
  const maleCentroidZ = new Array<number>(d).fill(0);
  const femaleCentroidZ = new Array<number>(d).fill(0);
  for (let i = 0; i < XTrain.length; i++) {
    const target = yTrain[i] === 0 ? maleCentroidZ : femaleCentroidZ;
    for (let j = 0; j < d; j++) target[j] += XTrain[i][j];
  }
  for (let j = 0; j < d; j++) {
    maleCentroidZ[j] /= Math.max(1, mTrainCount);
    femaleCentroidZ[j] /= Math.max(1, fTrainCount);
  }

  // 1. Primary Model: Random Forest (65 trees) + OOB Platt calibration
  const rf = trainRandomForest(XTrain, yTrain, 65, 8, 3, 2026);
  const platt = fitPlattScaling(rf.oobProb, yTrain);
  const rfTestProbs = XTest.map((x) => applyPlatt(predictForestRaw(rf.trees, x), platt.a, platt.b));
  const rfMetrics = evaluateBinaryModel(
    'Random Forest (Calibrated)',
    '65 Gini Trees · Bootstrap · √d Subsampling · Platt OOB Calibration',
    true,
    yTest,
    rfTestProbs,
  );

  // 2. Comparison Model: RBF Kernel SVM
  const gamma = 1 / d;
  const svm = trainRbfSvm(XTrain, yTrain, 1.6, gamma);
  const svmTestProbs = XTest.map((x) =>
    predictSvmProb(svm.supportVectors, svm.alphas, svm.labels, svm.bias, svm.gamma, x),
  );
  const svmMetrics = evaluateBinaryModel(
    'Support Vector Machine',
    'RBF Kernel (SMO) · C = 1.6 · γ = 0.04',
    false,
    yTest,
    svmTestProbs,
  );

  // 3. Comparison Model: L2 Logistic Regression
  const logReg = trainLogisticRegression(XTrain, yTrain, 0.12, 0.08, 450);
  const logTestProbs = XTest.map((x) => predictLogistic(logReg.weights, logReg.bias, x));
  const logMetrics = evaluateBinaryModel(
    'Logistic Regression',
    'L2-Regularized Cross-Entropy · Linear Decision Boundary',
    false,
    yTest,
    logTestProbs,
  );

  const featureImportances = FEATURE_NAMES.map((name, idx) => ({
    name,
    label: FEATURE_METADATA[name]?.label ?? name,
    importance: Number((rf.importances[idx] * 100).toFixed(2)),
  })).sort((a, b) => b.importance - a.importance);

  const summary: ModelSummary = {
    trainedAt: new Date().toISOString(),
    datasetDescription:
      custom.length > 0
        ? `Physically modeled acoustic voice corpus (240 samples) + ${custom.length} user-labeled audio recordings`
        : 'Physically modeled acoustic voice corpus (Rosenberg glottal source + 4-formant vocal tract filters with overlapping pitch ranges)',
    totalSamples: maleRows.length + femaleRows.length,
    maleSamples: maleRows.length,
    femaleSamples: femaleRows.length,
    customSamples: custom.length,
    trainSamples: XTrainRaw.length,
    testSamples: XTestRaw.length,
    featureCount: d,
    featureNames: FEATURE_NAMES,
    calibrationMethod: 'Out-of-Bag Platt Scaling (Sigmoid Calibration)',
    plattParams: platt,
    models: [rfMetrics, svmMetrics, logMetrics],
    featureImportances,
  };

  const artifact: TrainedArtifact = {
    version: 1,
    summary,
    scalerMean: scaler.mean,
    scalerStd: scaler.std,
    maleCentroidZ,
    femaleCentroidZ,
    randomForest: rf.trees,
    plattA: platt.a,
    plattB: platt.b,
    logisticWeights: logReg.weights,
    logisticBias: logReg.bias,
    svmSupportVectors: svm.supportVectors,
    svmAlphas: svm.alphas,
    svmLabels: svm.labels,
    svmBias: svm.bias,
    svmGamma: svm.gamma,
  };

  const tmpPath = `${MODEL_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(artifact), 'utf-8');
  fs.renameSync(tmpPath, MODEL_PATH);
  activeModel = artifact;
  return artifact;
}

export function getOrTrainModel(): TrainedArtifact {
  if (activeModel) return activeModel;
  try {
    if (fs.existsSync(MODEL_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf-8')) as TrainedArtifact;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.randomForest)) {
        activeModel = parsed;
        return parsed;
      }
    }
  } catch {
    // Fall through to retrain cleanly
  }
  return trainAndPersistModel();
}

export function getModelSummary(): ModelSummary {
  return getOrTrainModel().summary;
}

export function predictGender(features: AcousticFeatures): PredictionResult {
  const model = getOrTrainModel();
  const z = transformOne(features.featureVector, model.scalerMean, model.scalerStd);

  // 1. Primary: Calibrated Random Forest
  const rfRaw = predictForestRaw(model.randomForest, z);
  const rfCalibratedProb = applyPlatt(rfRaw, model.plattA, model.plattB);

  // 2. Comparison: RBF-SVM
  const svmProb = predictSvmProb(
    model.svmSupportVectors,
    model.svmAlphas,
    model.svmLabels,
    model.svmBias,
    model.svmGamma,
    z,
  );

  // 3. Comparison: Logistic Regression
  const logProb = predictLogistic(model.logisticWeights, model.logisticBias, z);

  // Primary prediction uses calibrated Random Forest
  const probabilityFemale = Math.max(0.01, Math.min(0.99, rfCalibratedProb));
  const probabilityMale = 1 - probabilityFemale;
  const predictedGender: GenderLabel = probabilityFemale >= 0.5 ? 'Female' : 'Male';
  const confidence = Math.max(probabilityFemale, probabilityMale) * 100;
  const decisionMargin = Math.abs(probabilityFemale - 0.5) * 200;

  const modelVotes: ModelVote[] = [
    {
      model: 'Random Forest',
      prediction: probabilityFemale >= 0.5 ? 'Female' : 'Male',
      probabilityFemale: Number((probabilityFemale * 100).toFixed(1)),
      confidence: Number((Math.max(probabilityFemale, 1 - probabilityFemale) * 100).toFixed(1)),
    },
    {
      model: 'SVM (RBF)',
      prediction: svmProb >= 0.5 ? 'Female' : 'Male',
      probabilityFemale: Number((svmProb * 100).toFixed(1)),
      confidence: Number((Math.max(svmProb, 1 - svmProb) * 100).toFixed(1)),
    },
    {
      model: 'Logistic Regression',
      prediction: logProb >= 0.5 ? 'Female' : 'Male',
      probabilityFemale: Number((logProb * 100).toFixed(1)),
      confidence: Number((Math.max(logProb, 1 - logProb) * 100).toFixed(1)),
    },
  ];

  const consensusCount = modelVotes.filter((v) => v.prediction === predictedGender).length;

  let reliabilityTier: 'High' | 'Moderate' | 'Low' = 'Moderate';
  if (
    confidence >= 82 &&
    consensusCount === 3 &&
    features.qualityStatus !== 'warning_noisy' &&
    features.qualityStatus !== 'warning_clipping'
  ) {
    reliabilityTier = 'High';
  } else if (confidence < 66 || consensusCount < 2 || features.qualityStatus === 'warning_noisy') {
    reliabilityTier = 'Low';
  }

  // Top acoustic feature drivers explaining the decision
  const impMap = new Map<string, number>();
  for (const fi of model.summary.featureImportances) {
    impMap.set(fi.name, fi.importance);
  }

  const featureContributions = FEATURE_NAMES.map((name, idx) => {
    const val = features.featureVector[idx];
    const distMale = Math.abs(z[idx] - model.maleCentroidZ[idx]);
    const distFemale = Math.abs(z[idx] - model.femaleCentroidZ[idx]);
    const leaning: GenderLabel = distFemale <= distMale ? 'Female' : 'Male';
    const meta = FEATURE_METADATA[name] ?? { label: name, unit: '' };
    return {
      name: meta.label,
      value: Number(val.toFixed(name === 'zcr' || name === 'rmsEnergy' || name === 'spectralFlatness' ? 4 : 2)),
      unit: meta.unit,
      zScore: Number(z[idx].toFixed(2)),
      leaning,
      importance: impMap.get(name) ?? 0,
    };
  })
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 8);

  const statusText =
    reliabilityTier === 'High'
      ? `Strong ${predictedGender.toLowerCase()} acoustic profile with ${consensusCount}/3 model agreement.`
      : reliabilityTier === 'Moderate'
        ? `Classified as ${predictedGender} with moderate calibrated probability; overlapping vocal characteristics noted.`
        : `Borderline acoustic profile (${confidence.toFixed(1)}% calibrated confidence). Try a longer, clearer recording for stronger separation.`;

  return {
    predictedGender,
    confidence: Number(confidence.toFixed(1)),
    probabilityFemale: Number((probabilityFemale * 100).toFixed(1)),
    probabilityMale: Number((probabilityMale * 100).toFixed(1)),
    rawVoteFemale: Number((rfRaw * 100).toFixed(1)),
    decisionMargin: Number(decisionMargin.toFixed(1)),
    reliabilityTier,
    consensusCount,
    modelVotes,
    featureContributions,
    analysisStatus: statusText,
    disclaimer:
      'Acoustic predictions estimate voice-frequency categories (Male / Female vocal range) and do not determine a speaker’s personal identity or gender.',
  };
}
