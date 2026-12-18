import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
} from 'lucide-react';
import { formatDuration } from '../utils/api.ts';
import { encodeWavBlob, mergeAndResample } from '../utils/wavRecorder.ts';
import { AudioPlayer } from './AudioPlayer.tsx';

interface RecordingStudioProps {
  isAnalyzing: boolean;
  analysisError: string | null;
  onAnalyzeBlob: (blob: Blob, filename: string, source: 'record') => void;
  onClearError: () => void;
  isDark: boolean;
  recordAction?: { id: number; type: 'start' | 'stop' } | null;
  onRecordingStateChange?: (recording: boolean) => void;
}

type RecState = 'idle' | 'recording' | 'paused' | 'stopped';

const TARGET_SAMPLE_RATE = 16000;

export function RecordingStudio({
  isAnalyzing,
  analysisError,
  onAnalyzeBlob,
  onClearError,
  isDark,
  recordAction,
  onRecordingStateChange,
}: RecordingStudioProps) {
  const [recState, setRecState] = useState<RecState>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedDurationSec, setRecordedDurationSec] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [levelPct, setLevelPct] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const isPausedRef = useRef<boolean>(false);
  const isDarkRef = useRef<boolean>(isDark);
  const audioUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);
  const lastActionIdRef = useRef<number>(0);
  const recStateRef = useRef<RecState>('idle');

  useEffect(() => {
    recStateRef.current = recState;
    onRecordingStateChange?.(recState === 'recording');
  }, [recState, onRecordingStateChange]);

  useEffect(() => {
    return () => {
      onRecordingStateChange?.(false);
    };
  }, [onRecordingStateChange]);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  const revokeCurrentAudioUrl = () => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const cleanupAudioGraph = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceNodeRef.current = null;
    }
    if (zeroGainRef.current) {
      try {
        zeroGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      zeroGainRef.current = null;
    }
    analyserRef.current = null;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupAudioGraph();
      revokeCurrentAudioUrl();
    };
  }, []);

  const drawLiveWaveform = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      if (!analyserRef.current) return;
      analyser.getByteTimeDomainData(dataArray);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = isDarkRef.current ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      let sumSq = 0;
      for (let i = 0; i < bufferLength; i++) {
        const norm = (dataArray[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / bufferLength);
      setLevelPct(Math.min(100, Math.round(rms * 280)));

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#7c3aed');
      grad.addColorStop(0.5, '#6366f1');
      grad.addColorStop(1, '#3b82f6');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.5;
      ctx.beginPath();

      const sliceWidth = w / bufferLength;
      let x = 0;
      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * h) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      rafRef.current = requestAnimationFrame(render);
    };

    render();
  };

  const startTimer = () => {
    startedAtRef.current = Date.now();
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      const totalMs = accumulatedMsRef.current + (Date.now() - startedAtRef.current);
      setElapsedSec(totalMs / 1000);
    }, 100);
  };

  const stopTimer = () => {
    accumulatedMsRef.current += Date.now() - startedAtRef.current;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleStart = async () => {
    onClearError();
    setMicError(null);
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordedDurationSec(0);
    pcmChunksRef.current = [];
    accumulatedMsRef.current = 0;
    isPausedRef.current = false;
    setElapsedSec(0);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('Microphone recording is not supported in this browser. Try uploading a WAV or MP3 file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      audioCtxRef.current = audioCtx;
      sampleRateRef.current = audioCtx.sampleRate;

      const source = audioCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyserRef.current = analyser;

      // Capture raw mono PCM samples directly (guarantees universally playable WAV output)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const zeroGain = audioCtx.createGain();
      zeroGain.gain.value = 0;
      zeroGainRef.current = zeroGain;

      processor.onaudioprocess = (event) => {
        if (isPausedRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        // Copy buffer since Web Audio reuses internal array across callbacks
        pcmChunksRef.current.push(new Float32Array(input));
      };

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(audioCtx.destination);

      setRecState('recording');
      startTimer();
      drawLiveWaveform();
    } catch (err) {
      cleanupAudioGraph();
      const msg =
        err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? 'Microphone access was denied. Please allow microphone permission in your browser settings or use Audio Upload.'
          : 'Could not access a microphone device. Connect a microphone or upload an existing audio clip.';
      setMicError(msg);
      setRecState('idle');
    }
  };

  const handlePause = () => {
    if (recState !== 'recording') return;
    isPausedRef.current = true;
    stopTimer();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setLevelPct(0);
    setRecState('paused');
  };

  const handleResume = () => {
    if (recState !== 'paused') return;
    isPausedRef.current = false;
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => undefined);
    }
    startTimer();
    setRecState('recording');
    drawLiveWaveform();
  };

  const handleStop = () => {
    if (recState !== 'recording' && recState !== 'paused') return;
    if (recState === 'recording') stopTimer();
    isPausedRef.current = true;

    const captured = [...pcmChunksRef.current];
    const sourceRate = sampleRateRef.current;
    cleanupAudioGraph();
    setLevelPct(0);

    const resampled = mergeAndResample(captured, sourceRate, TARGET_SAMPLE_RATE);
    if (resampled.length < TARGET_SAMPLE_RATE * 0.15) {
      setMicError('No audio samples were captured. Please verify your microphone is not muted and try again.');
      setRecState('idle');
      return;
    }

    const wavBlob = encodeWavBlob(resampled, TARGET_SAMPLE_RATE);
    const duration = resampled.length / TARGET_SAMPLE_RATE;
    const url = URL.createObjectURL(wavBlob);
    revokeCurrentAudioUrl();
    audioUrlRef.current = url;

    setAudioBlob(wavBlob);
    setAudioUrl(url);
    setRecordedDurationSec(duration);
    setElapsedSec(duration);
    setRecState('stopped');
  };

  const handleReset = () => {
    onClearError();
    setMicError(null);
    cleanupAudioGraph();
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    pcmChunksRef.current = [];
    setElapsedSec(0);
    setRecordedDurationSec(0);
    accumulatedMsRef.current = 0;
    isPausedRef.current = false;
    setLevelPct(0);
    setRecState('idle');
  };

  const handleAnalyze = () => {
    if (!audioBlob || audioBlob.size === 0) {
      setMicError('No recorded audio available. Please record a short clip first.');
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    onAnalyzeBlob(audioBlob, `mic_recording_${stamp}.wav`, 'record');
  };

  useEffect(() => {
    if (!recordAction || recordAction.id === lastActionIdRef.current) return;
    lastActionIdRef.current = recordAction.id;
    if (recordAction.type === 'start') {
      if (recStateRef.current === 'paused') {
        handleResume();
      } else if (recStateRef.current !== 'recording') {
        void handleStart();
      }
    } else if (recordAction.type === 'stop') {
      if (recStateRef.current === 'recording' || recStateRef.current === 'paused') {
        handleStop();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordAction]);

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Voice Recording Studio
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Speak naturally for 2 to 6 seconds in a quiet room. Audio is captured as uncompressed 16 kHz mono WAV
              for crisp playback and reliable analysis.
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {formatDuration(elapsedSec)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-end gap-2 mt-0.5">
              {recState === 'recording' && (
                <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" aria-hidden="true" />
              )}
              <span>
                {recState === 'idle' && 'Ready to record'}
                {recState === 'recording' && 'Recording live'}
                {recState === 'paused' && 'Recording paused'}
                {recState === 'stopped' && 'Ready for playback & analysis'}
              </span>
            </div>
          </div>
        </div>

        {/* Live Oscilloscope Canvas */}
        <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/70 p-4 overflow-hidden">
          <canvas ref={canvasRef} width={960} height={180} className="w-full h-[170px] block" />

          {recState === 'idle' && (
            <button
              type="button"
              onClick={handleStart}
              aria-label="Start recording from microphone"
              className="absolute inset-0 w-full h-full flex flex-col items-center justify-center gap-3 group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-violet-500"
            >
              <div className="w-12 h-12 rounded-full bg-violet-500/15 border border-violet-500/35 flex items-center justify-center text-violet-600 dark:text-violet-400 group-hover:scale-105 group-hover:bg-violet-600 group-hover:text-white group-active:scale-95 transition-all">
                <Mic className="w-5 h-5" />
              </div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 group-hover:text-violet-600 dark:group-hover:text-violet-300 transition-colors">
                Click here or Start Recording to begin capturing audio
              </span>
            </button>
          )}

          {recState === 'recording' && (
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-md bg-rose-500/15 border border-rose-500/30 text-[11px] font-mono text-rose-600 dark:text-rose-300 tabular-nums"
              animate={{ opacity: [0.75, 1, 0.75] }}
              transition={{ duration: 1.4, repeat: Infinity }}
            >
              INPUT {levelPct}%
            </motion.div>
          )}
        </div>

        {/* Input Level Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Microphone Input Level</span>
            <span className="font-mono tabular-nums">{levelPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-transform origin-left duration-75 bg-gradient-to-r from-blue-500 via-violet-500 to-rose-500"
              style={{ width: '100%', transform: `scaleX(${levelPct / 100})` }}
            />
          </div>
        </div>

        {/* Errors (shown above controls so never missed) */}
        {(micError || analysisError) && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-sm text-rose-800 dark:text-rose-200 space-y-1">
              <div className="font-semibold">Unable to complete recording analysis</div>
              <p className="text-xs leading-relaxed opacity-90">{micError || analysisError}</p>
            </div>
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {recState === 'idle' && (
            <button
              type="button"
              onClick={handleStart}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              Start Recording
            </button>
          )}

          {recState === 'recording' && (
            <>
              <button
                type="button"
                onClick={handlePause}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                Pause
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                Stop Recording
              </button>
            </>
          )}

          {recState === 'paused' && (
            <>
              <button
                type="button"
                onClick={handleResume}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Resume
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                Stop
              </button>
            </>
          )}

          {recState === 'stopped' && (
            <>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleAnalyze}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 transition-all disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isAnalyzing ? 'Analyzing Acoustics...' : 'Analyze Recording'}
              </button>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleReset}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Re-record
              </button>
            </>
          )}
        </div>

        {/* Recorded Playback */}
        {audioUrl && recState === 'stopped' && (
          <div className="pt-2 space-y-2">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Preview recording before submitting ({recordedDurationSec.toFixed(1)}s · 16 kHz mono WAV)
            </div>
            <AudioPlayer src={audioUrl} label="Recorded Voice Take" durationHint={recordedDurationSec} />
          </div>
        )}
      </div>

      {/* Practical Capture Guidelines */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          {
            title: '01. Ideal Phrase Length',
            body: 'Read one full sentence aloud (about 2–6 seconds). Clips shorter than 0.6s are automatically rejected.',
          },
          {
            title: '02. Keep Distance Steady',
            body: 'Stay 15–25 cm from the microphone and avoid breath bursts or loud clipping above 0 dBFS.',
          },
          {
            title: '03. Minimize Background Hum',
            body: 'Pause music, fans, or crosstalk. High-noise recordings trigger the SNR/HNR quality gate.',
          },
        ].map((tip) => (
          <div key={tip.title} className="glass-subtle rounded-xl p-5 space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{tip.title}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{tip.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
