/**
 * Encodes mono Float32Array samples into a universally playable 16-bit PCM RIFF/WAVE Blob.
 * Unlike MediaRecorder WebM/Opus blobs, WAV files carry exact duration headers,
 * support instant seeking, and play reliably in Chrome, Safari, Firefox, Edge, and iframes.
 */
export function encodeWavBlob(samples: Float32Array, sampleRate = 16000): Blob {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Audio format = PCM
  view.setUint16(22, 1, true); // Channels = mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Merges captured Float32Array chunks and linearly resamples from sourceRate to targetRate.
 */
export function mergeAndResample(
  chunks: Float32Array[],
  sourceRate: number,
  targetRate = 16000,
): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) totalLength += chunk.length;
  if (totalLength === 0) return new Float32Array(0);

  const merged = new Float32Array(totalLength);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }

  if (Math.abs(sourceRate - targetRate) < 1) {
    return merged;
  }

  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.floor(totalLength / ratio));
  const resampled = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(totalLength - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    resampled[i] = merged[idx0] * (1 - frac) + merged[idx1] * frac;
  }

  return resampled;
}
