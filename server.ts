import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import type { HistoryRecord } from './src/types.ts';
import { decodeAudioToPcm, encodePcmToWav, extractAcousticFeatures } from './server/dsp.ts';
import { generateDemoSampleWav } from './server/dataset.ts';
import {
  clearCustomSamples,
  getModelSummary,
  getOrTrainModel,
  predictGender,
  saveCustomSample,
  trainAndPersistModel,
} from './server/ml.ts';
import {
  appendHistoryRecord,
  clearHistory,
  deleteHistoryRecord,
  exportHistoryToCsv,
  extToMime,
  getHistoryRecord,
  isValidUuid,
  loadHistory,
  removeAudioFile,
  resolveAudioPath,
  sanitizeDisplayFilename,
  sanitizeExtension,
  saveAudioBuffer,
  saveNormalizedWav,
} from './server/storage.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_EXTENSIONS = new Set([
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
]);
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    const okMime =
      !mime ||
      mime.startsWith('audio/') ||
      mime === 'video/webm' ||
      mime === 'video/mp4' ||
      mime === 'video/ogg' ||
      mime === 'application/octet-stream';
    if (ALLOWED_EXTENSIONS.has(ext) || okMime) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported audio format. Please upload WAV, MP3, M4A, MP4, OGG, WEBM, FLAC, or AAC.'));
    }
  },
});

const labelSchema = z.enum(['Male', 'Female']);
const sampleKindSchema = z.enum(['male', 'female', 'ambiguous', 'noisy']);

function mapRejectionCode(message: string): 'too_short' | 'silent' | 'no_voice' | 'too_noisy' {
  const lower = message.toLowerCase();
  if (lower.includes('too short')) return 'too_short';
  if (lower.includes('silent')) return 'silent';
  if (lower.includes('noise') || lower.includes('clipping')) return 'too_noisy';
  return 'no_voice';
}

async function processAudioBuffer(
  buffer: Buffer,
  displayFilename: string,
  mimeType: string,
  source: 'record' | 'upload' | 'sample',
): Promise<{ ok: boolean; status: number; record?: HistoryRecord; error?: string; errorCode?: string }> {
  const ext = sanitizeExtension(displayFilename, mimeType);
  const { id, storedPath } = saveAudioBuffer(buffer, ext);

  let pcm: Float32Array;
  try {
    pcm = await decodeAudioToPcm(storedPath);
  } catch (err) {
    removeAudioFile(id);
    console.error('[VoxSense] Audio decode failed:', displayFilename, err);
    return {
      ok: false,
      status: 422,
      error:
        err instanceof Error
          ? err.message
          : 'Could not decode this audio file. Please try WAV, MP3, or a fresh microphone recording.',
      errorCode: 'decode_failed',
    };
  }

  // Save a normalized 16 kHz mono 16-bit PCM WAV so every browser can play & seek reliably
  let normalizedMime = extToMime(ext);
  try {
    const normalizedWav = encodePcmToWav(pcm, 16000);
    if (ext !== '.wav') {
      removeAudioFile(id);
    }
    saveNormalizedWav(id, normalizedWav);
    normalizedMime = 'audio/wav';
  } catch (err) {
    console.error('[VoxSense] Normalized WAV write failed, keeping original:', err);
  }

  const features = extractAcousticFeatures(pcm, 16000);

  if (features.qualityStatus === 'rejected') {
    const errorCode = mapRejectionCode(features.qualityMessage);
    const rejectedRecord: HistoryRecord = {
      id,
      createdAt: new Date().toISOString(),
      filename: sanitizeDisplayFilename(displayFilename),
      source,
      durationSec: features.durationSec,
      audioUrl: `/api/history/${id}/audio`,
      mimeType: normalizedMime,
      qualityStatus: 'rejected',
      qualityMessage: features.qualityMessage,
      predictedGender: null,
      confidence: null,
      probabilityFemale: null,
      meanPitch: features.meanPitch,
      medianPitch: features.medianPitch,
      hnrDb: features.hnrDb,
      features,
      prediction: null,
      errorCode,
    };
    appendHistoryRecord(rejectedRecord);
    return {
      ok: false,
      status: 422,
      error: features.qualityMessage,
      errorCode,
      record: rejectedRecord,
    };
  }

  const prediction = predictGender(features);
  const record: HistoryRecord = {
    id,
    createdAt: new Date().toISOString(),
    filename: sanitizeDisplayFilename(displayFilename),
    source,
    durationSec: features.durationSec,
    audioUrl: `/api/history/${id}/audio`,
    mimeType: normalizedMime,
    qualityStatus: features.qualityStatus,
    qualityMessage: features.qualityMessage,
    predictedGender: prediction.predictedGender,
    confidence: prediction.confidence,
    probabilityFemale: prediction.probabilityFemale,
    meanPitch: features.meanPitch,
    medianPitch: features.medianPitch,
    hnrDb: features.hnrDb,
    features,
    prediction,
  };
  appendHistoryRecord(record);
  return { ok: true, status: 200, record };
}

async function startServer(): Promise<void> {
  // Ensure the trained ML model exists before accepting traffic
  getOrTrainModel();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/model/metrics', (_req, res) => {
    res.json(getModelSummary());
  });

  app.post('/api/model/retrain', (_req, res) => {
    try {
      const artifact = trainAndPersistModel();
      res.json(artifact.summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Model retraining failed.',
      });
    }
  });

  app.post('/api/model/add-sample', (req, res) => {
    upload.single('audio')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message });
        return;
      }
      const parsedLabel = labelSchema.safeParse(req.body?.label);
      if (!parsedLabel.success) {
        res.status(400).json({ error: 'Label must be either Male or Female.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please attach an audio file to add to the training set.' });
        return;
      }
      const ext = sanitizeExtension(req.file.originalname, req.file.mimetype);
      const { id, storedPath } = saveAudioBuffer(req.file.buffer, ext);
      try {
        const pcm = await decodeAudioToPcm(storedPath);
        const features = extractAcousticFeatures(pcm, 16000);
        if (features.qualityStatus === 'rejected') {
          res.status(422).json({ error: `Sample rejected: ${features.qualityMessage}` });
          return;
        }
        saveCustomSample({
          id,
          label: parsedLabel.data === 'Female' ? 1 : 0,
          featureVector: features.featureVector,
          addedAt: new Date().toISOString(),
          filename: sanitizeDisplayFilename(req.file.originalname),
        });
        const artifact = trainAndPersistModel();
        res.json({
          added: { id, label: parsedLabel.data, filename: sanitizeDisplayFilename(req.file.originalname) },
          summary: artifact.summary,
        });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : 'Failed to process training sample.',
        });
      } finally {
        removeAudioFile(id);
      }
    });
  });

  app.delete('/api/model/custom-samples', (_req, res) => {
    try {
      clearCustomSamples();
      const artifact = trainAndPersistModel();
      res.json(artifact.summary);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset dataset.' });
    }
  });

  app.post('/api/analyze', (req, res) => {
    upload.single('audio')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Audio file exceeds the 20 MB limit. Please trim or compress the recording.'
            : uploadErr.message;
        res.status(400).json({ error: msg, errorCode: 'unsupported_format' });
        return;
      }
      if (!req.file || req.file.buffer.length === 0) {
        res.status(400).json({ error: 'No audio file received. Record or upload an audio clip first.', errorCode: 'unsupported_format' });
        return;
      }
      const sourceRaw = String(req.body?.source || 'upload');
      const source: 'record' | 'upload' = sourceRaw === 'record' ? 'record' : 'upload';

      try {
        const result = await processAudioBuffer(
          req.file.buffer,
          req.file.originalname || 'voice_recording.wav',
          req.file.mimetype || 'audio/wav',
          source,
        );
        if (!result.ok) {
          res.status(result.status).json({
            error: result.error,
            errorCode: result.errorCode,
            record: result.record,
          });
          return;
        }
        res.json({ record: result.record });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unexpected server error during audio analysis.',
          errorCode: 'server_error',
        });
      }
    });
  });

  app.get('/api/sample-audio/:kind', (req, res) => {
    const parsed = sampleKindSchema.safeParse(req.params.kind);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sample type.' });
      return;
    }
    const { wav, filename } = generateDemoSampleWav(parsed.data);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(wav.length));
    res.send(wav);
  });

  app.post('/api/analyze-sample/:kind', async (req, res) => {
    const parsed = sampleKindSchema.safeParse(req.params.kind);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sample type.' });
      return;
    }
    try {
      const { wav, filename } = generateDemoSampleWav(parsed.data);
      const result = await processAudioBuffer(wav, filename, 'audio/wav', 'sample');
      if (!result.ok) {
        res.status(result.status).json({
          error: result.error,
          errorCode: result.errorCode,
          record: result.record,
        });
        return;
      }
      res.json({ record: result.record });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to analyze sample audio.',
        errorCode: 'server_error',
      });
    }
  });

  app.get('/api/history', (_req, res) => {
    res.json({ records: loadHistory() });
  });

  app.get('/api/history/export', (_req, res) => {
    const csv = exportHistoryToCsv(loadHistory());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="voxsense_analysis_history.csv"');
    res.send(csv);
  });

  app.get('/api/history/:id', (req, res) => {
    const record = getHistoryRecord(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Analysis record not found.' });
      return;
    }
    res.json({ record });
  });

  app.get('/api/history/:id/audio', (req, res) => {
    if (!isValidUuid(req.params.id)) {
      res.status(400).json({ error: 'Invalid audio identifier.' });
      return;
    }
    const resolved = resolveAudioPath(req.params.id);
    if (!resolved) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const stat = fs.statSync(resolved.fullPath);
    const mime = extToMime(resolved.ext);
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': mime,
      });
      fs.createReadStream(resolved.fullPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(resolved.fullPath).pipe(res);
    }
  });

  app.delete('/api/history/:id', (req, res) => {
    const deleted = deleteHistoryRecord(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Analysis record not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.delete('/api/history', (_req, res) => {
    clearHistory();
    res.json({ cleared: true });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VoxSense Studio running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
