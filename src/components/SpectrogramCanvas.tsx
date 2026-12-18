import { useEffect, useRef, useState } from 'react';

interface SpectrogramCanvasProps {
  matrix: number[][];
  durationSec: number;
  maxFreqHz?: number;
  isDark: boolean;
}

function heatColor(v: number, isDark: boolean): [number, number, number] {
  const x = Math.max(0, Math.min(1, v));
  if (isDark) {
    // Deep slate -> Indigo -> Electric Violet -> Electric Blue -> Cyan-White
    if (x < 0.28) {
      const t = x / 0.28;
      return [
        Math.round(11 + t * (55 - 11)),
        Math.round(15 + t * (28 - 15)),
        Math.round(28 + t * (98 - 28)),
      ];
    }
    if (x < 0.62) {
      const t = (x - 0.28) / 0.34;
      return [
        Math.round(55 + t * (124 - 55)),
        Math.round(28 + t * (58 - 28)),
        Math.round(98 + t * (237 - 98)),
      ];
    }
    if (x < 0.85) {
      const t = (x - 0.62) / 0.23;
      return [
        Math.round(124 + t * (56 - 124)),
        Math.round(58 + t * (189 - 58)),
        Math.round(237 + t * (248 - 237)),
      ];
    }
    const t = (x - 0.85) / 0.15;
    return [
      Math.round(56 + t * (224 - 56)),
      Math.round(189 + t * (242 - 189)),
      Math.round(248 + t * (254 - 248)),
    ];
  }

  // Light mode: crisp paper white -> soft blue -> electric blue -> deep violet
  if (x < 0.3) {
    const t = x / 0.3;
    return [
      Math.round(248 - t * (248 - 219)),
      Math.round(250 - t * (250 - 234)),
      Math.round(252 - t * (252 - 254)),
    ];
  }
  if (x < 0.65) {
    const t = (x - 0.3) / 0.35;
    return [
      Math.round(219 - t * (219 - 99)),
      Math.round(234 - t * (234 - 102)),
      Math.round(254 - t * (254 - 241)),
    ];
  }
  const t = (x - 0.65) / 0.35;
  return [
    Math.round(99 - t * (99 - 67)),
    Math.round(102 - t * (102 - 24)),
    Math.round(241 - t * (241 - 155)),
  ];
}

export function SpectrogramCanvas({
  matrix,
  durationSec,
  maxFreqHz = 4000,
  isDark,
}: SpectrogramCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [probe, setProbe] = useState<{ time: number; freq: number; energy: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || matrix.length === 0) return;
    const cols = matrix.length;
    const rows = matrix[0]?.length ?? 0;
    if (rows === 0) return;

    const width = 640;
    const height = 220;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;

    for (let px = 0; px < width; px++) {
      const colF = (px / width) * cols;
      const c0 = Math.min(cols - 1, Math.floor(colF));
      const c1 = Math.min(cols - 1, c0 + 1);
      const cf = colF - c0;

      for (let py = 0; py < height; py++) {
        const rowF = (1 - py / height) * rows;
        const r0 = Math.min(rows - 1, Math.max(0, Math.floor(rowF)));
        const r1 = Math.min(rows - 1, r0 + 1);
        const rf = Math.max(0, rowF - r0);

        const v00 = matrix[c0][r0];
        const v10 = matrix[c1][r0];
        const v01 = matrix[c0][r1];
        const v11 = matrix[c1][r1];
        const val = (v00 * (1 - cf) + v10 * cf) * (1 - rf) + (v01 * (1 - cf) + v11 * cf) * rf;

        const [r, g, b] = heatColor(val, isDark);
        const idx = (py * width + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, [matrix, isDark]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || matrix.length === 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const col = Math.min(matrix.length - 1, Math.floor(nx * matrix.length));
    const rows = matrix[0]?.length ?? 1;
    const row = Math.min(rows - 1, Math.floor(ny * rows));
    setProbe({
      time: Number((nx * durationSec).toFixed(2)),
      freq: Math.round(ny * maxFreqHz),
      energy: Number((matrix[col]?.[row] ?? 0).toFixed(2)),
    });
  };

  return (
    <div className="space-y-2">
      <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setProbe(null)}
          className="w-full h-[210px] block cursor-crosshair"
        />
        <div className="absolute left-2 top-2 bottom-2 flex flex-col justify-between pointer-events-none font-mono text-[10px] tabular-nums text-white/90 bg-slate-950/45 px-1.5 py-1 rounded">
          <span>{(maxFreqHz / 1000).toFixed(1)} kHz</span>
          <span>2.0 kHz</span>
          <span>0 Hz</span>
        </div>
        {probe && (
          <div className="absolute right-2.5 top-2.5 pointer-events-none font-mono text-[11px] tabular-nums text-white bg-slate-950/80 border border-slate-700/80 px-2.5 py-1 rounded-md">
            t = {probe.time.toFixed(2)}s · {probe.freq} Hz · rel {probe.energy.toFixed(2)}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 px-1">
        <span>0.00 s</span>
        <div className="flex items-center gap-2">
          <span>Low</span>
          <div
            className="w-24 h-2 rounded-full"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, #0b0f1c, #371c62, #7c3aed, #38bdf8, #e0f2fe)'
                : 'linear-gradient(90deg, #f8fafc, #dbeafe, #6366f1, #43189b)',
            }}
          />
          <span>High Energy</span>
        </div>
        <span>{durationSec.toFixed(2)} s</span>
      </div>
    </div>
  );
}
