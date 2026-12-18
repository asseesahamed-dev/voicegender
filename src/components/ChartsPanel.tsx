import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AcousticFeatures,
  ModelMetrics,
  PitchPoint,
  SpectrumPoint,
  WaveformBucket,
} from '../types.ts';

function useChartPalette(isDark: boolean) {
  return {
    grid: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)',
    axis: isDark ? '#94a3b8' : '#64748b',
    tooltipBg: isDark ? '#0f172a' : '#ffffff',
    tooltipBorder: isDark ? '#334155' : '#e2e8f0',
    tooltipText: isDark ? '#f1f5f9' : '#0f172a',
  };
}

export function WaveformChart({ data, isDark }: { data: WaveformBucket[]; isDark: boolean }) {
  const c = useChartPalette(isDark);
  const chartData = data.map((d) => ({
    time: d.time,
    peakPos: d.max,
    peakNeg: d.min,
    rms: d.rms,
  }));

  return (
    <div className="h-[210px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="wavePos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.65} />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.08} />
            </linearGradient>
            <linearGradient id="waveNeg" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.55} />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.08} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${Number(v).toFixed(1)}s`}
            minTickGap={34}
            axisLine={{ stroke: c.grid }}
            tickLine={false}
          />
          <YAxis
            domain={[-1, 1]}
            ticks={[-1, -0.5, 0, 0.5, 1]}
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine y={0} stroke={c.axis} strokeOpacity={0.35} />
          <Tooltip
            contentStyle={{
              backgroundColor: c.tooltipBg,
              border: `1px solid ${c.tooltipBorder}`,
              borderRadius: '8px',
              color: c.tooltipText,
              fontSize: '12px',
              fontFamily: 'IBM Plex Mono',
            }}
            labelFormatter={(v) => `Time: ${Number(v).toFixed(2)}s`}
          />
          <Area
            type="monotone"
            dataKey="peakPos"
            name="Max Amplitude"
            stroke="#8b5cf6"
            strokeWidth={1.5}
            fill="url(#wavePos)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="peakNeg"
            name="Min Amplitude"
            stroke="#3b82f6"
            strokeWidth={1.5}
            fill="url(#waveNeg)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PitchContourChart({
  data,
  meanPitch,
  isDark,
}: {
  data: PitchPoint[];
  meanPitch: number;
  isDark: boolean;
}) {
  const c = useChartPalette(isDark);
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${Number(v).toFixed(1)}s`}
            minTickGap={34}
            axisLine={{ stroke: c.grid }}
            tickLine={false}
          />
          <YAxis
            domain={[60, 340]}
            ticks={[80, 120, 165, 210, 260, 320]}
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${v}`}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine
            y={165}
            stroke="#94a3b8"
            strokeDasharray="4 4"
            strokeOpacity={0.6}
            label={{ value: '165 Hz overlap', position: 'insideTopRight', fill: c.axis, fontSize: 10 }}
          />
          {meanPitch > 0 && (
            <ReferenceLine
              y={meanPitch}
              stroke="#3b82f6"
              strokeWidth={1.2}
              strokeDasharray="2 2"
              strokeOpacity={0.8}
            />
          )}
          <Tooltip
            contentStyle={{
              backgroundColor: c.tooltipBg,
              border: `1px solid ${c.tooltipBorder}`,
              borderRadius: '8px',
              color: c.tooltipText,
              fontSize: '12px',
              fontFamily: 'IBM Plex Mono',
            }}
            labelFormatter={(v) => `Time: ${Number(v).toFixed(2)}s`}
            formatter={(val) => (val === null ? ['Unvoiced', 'F0'] : [`${Number(val).toFixed(1)} Hz`, 'F0 Pitch'])}
          />
          <Line
            type="monotone"
            dataKey="f0"
            stroke="#8b5cf6"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpectrumChart({ data, isDark }: { data: SpectrumPoint[]; isDark: boolean }) {
  const c = useChartPalette(isDark);
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="specFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.5} />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="freq"
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${(Number(v) / 1000).toFixed(1)}k`}
            minTickGap={28}
            axisLine={{ stroke: c.grid }}
            tickLine={false}
          />
          <YAxis
            domain={[-72, 0]}
            ticks={[-72, -48, -24, 0]}
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${v}`}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: c.tooltipBg,
              border: `1px solid ${c.tooltipBorder}`,
              borderRadius: '8px',
              color: c.tooltipText,
              fontSize: '12px',
              fontFamily: 'IBM Plex Mono',
            }}
            labelFormatter={(v) => `${v} Hz`}
            formatter={(val) => [`${Number(val).toFixed(1)} dB`, 'Magnitude']}
          />
          <Area
            type="monotone"
            dataKey="db"
            stroke="#3b82f6"
            strokeWidth={1.8}
            fill="url(#specFill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MfccChart({ mfcc, isDark }: { mfcc: AcousticFeatures['mfcc']; isDark: boolean }) {
  const c = useChartPalette(isDark);
  const data = mfcc.map((val, i) => ({
    name: `C${i + 1}`,
    value: Number(val.toFixed(2)),
  }));

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            axisLine={{ stroke: c.grid }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine y={0} stroke={c.axis} strokeOpacity={0.45} />
          <Tooltip
            contentStyle={{
              backgroundColor: c.tooltipBg,
              border: `1px solid ${c.tooltipBorder}`,
              borderRadius: '8px',
              color: c.tooltipText,
              fontSize: '12px',
              fontFamily: 'IBM Plex Mono',
            }}
            formatter={(val) => [Number(val).toFixed(3), 'MFCC Value']}
          />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((entry, idx) => (
              <Cell key={entry.name} fill={entry.value >= 0 ? (idx < 4 ? '#7c3aed' : '#8b5cf6') : '#3b82f6'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ModelComparisonChart({ models, isDark }: { models: ModelMetrics[]; isDark: boolean }) {
  const c = useChartPalette(isDark);
  const data = models.map((m) => ({
    name: m.name.replace(' (Calibrated)', '').replace('Support Vector Machine', 'SVM (RBF)'),
    Accuracy: m.accuracy,
    Precision: m.precision,
    Recall: m.recall,
    F1: m.f1Score,
  }));

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 11, fill: c.axis }}
            axisLine={{ stroke: c.grid }}
            tickLine={false}
          />
          <YAxis
            domain={[60, 100]}
            tick={{ fontSize: 11, fill: c.axis, fontFamily: 'IBM Plex Mono' }}
            tickFormatter={(v) => `${v}%`}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: c.tooltipBg,
              border: `1px solid ${c.tooltipBorder}`,
              borderRadius: '8px',
              color: c.tooltipText,
              fontSize: '12px',
              fontFamily: 'IBM Plex Mono',
            }}
            formatter={(val) => [`${val}%`, '']}
          />
          <Bar dataKey="Accuracy" fill="#7c3aed" radius={[3, 3, 0, 0]} />
          <Bar dataKey="Precision" fill="#3b82f6" radius={[3, 3, 0, 0]} />
          <Bar dataKey="Recall" fill="#6366f1" radius={[3, 3, 0, 0]} />
          <Bar dataKey="F1" fill="#06b6d4" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ConfusionMatrixGrid({ matrix }: { matrix: [[number, number], [number, number]] }) {
  const [[tn, fp], [fn, tp]] = matrix;
  const total = Math.max(1, tn + fp + fn + tp);

  const cellClass = (count: number, diagonal: boolean) => {
    const ratio = count / total;
    if (diagonal) {
      return ratio > 0.35
        ? 'bg-violet-600/25 dark:bg-violet-500/30 border-violet-500/40 text-violet-950 dark:text-violet-100'
        : 'bg-blue-500/15 border-blue-500/30 text-blue-950 dark:text-blue-100';
    }
    return count === 0
      ? 'bg-slate-100/80 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
      : 'bg-rose-500/15 border-rose-500/30 text-rose-800 dark:text-rose-200';
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[80px_1fr_1fr] gap-2 items-center text-xs text-slate-500 dark:text-slate-400">
        <div />
        <div className="text-center font-medium">Pred: Male</div>
        <div className="text-center font-medium">Pred: Female</div>

        <div className="font-medium text-right pr-2">Actual: Male</div>
        <div className={`rounded-lg border p-3 text-center ${cellClass(tn, true)}`}>
          <div className="font-mono text-xl font-semibold tabular-nums">{tn}</div>
          <div className="text-[11px] opacity-80">True Male</div>
        </div>
        <div className={`rounded-lg border p-3 text-center ${cellClass(fp, false)}`}>
          <div className="font-mono text-xl font-semibold tabular-nums">{fp}</div>
          <div className="text-[11px] opacity-80">False Female</div>
        </div>

        <div className="font-medium text-right pr-2">Actual: Female</div>
        <div className={`rounded-lg border p-3 text-center ${cellClass(fn, false)}`}>
          <div className="font-mono text-xl font-semibold tabular-nums">{fn}</div>
          <div className="text-[11px] opacity-80">False Male</div>
        </div>
        <div className={`rounded-lg border p-3 text-center ${cellClass(tp, true)}`}>
          <div className="font-mono text-xl font-semibold tabular-nums">{tp}</div>
          <div className="text-[11px] opacity-80">True Female</div>
        </div>
      </div>
    </div>
  );
}
