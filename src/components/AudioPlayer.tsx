import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { formatDuration } from '../utils/api.ts';

interface AudioPlayerProps {
  src: string;
  label?: string;
  durationHint?: number;
}

/**
 * Dual-engine audio player:
 * 1) Uses native HTMLAudioElement for fast streaming & range scrubbing.
 * 2) Automatically falls back to Web Audio API decodeAudioData if the browser
 *    rejects the container/codec or reports a media error (common in sandboxed iframes).
 */
export function AudioPlayer({ src, label, durationHint }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const usingFallbackRef = useRef(false);
  const fallbackCtxRef = useRef<AudioContext | null>(null);
  const fallbackBufferRef = useRef<AudioBuffer | null>(null);
  const fallbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const fallbackGainRef = useRef<GainNode | null>(null);
  const fallbackStartRef = useRef<number>(0);
  const fallbackOffsetRef = useRef<number>(0);
  const fallbackTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHint ?? 0);
  const [error, setError] = useState<string | null>(null);

  const stopFallbackPlayback = (resetOffset = false) => {
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (fallbackSourceRef.current) {
      try {
        fallbackSourceRef.current.onended = null;
        fallbackSourceRef.current.stop();
        fallbackSourceRef.current.disconnect();
      } catch {
        // Already stopped
      }
      fallbackSourceRef.current = null;
    }
    if (resetOffset) {
      fallbackOffsetRef.current = 0;
      setCurrentTime(0);
    }
  };

  useEffect(() => {
    stopFallbackPlayback(true);
    usingFallbackRef.current = false;
    fallbackBufferRef.current = null;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(durationHint && Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 0);
    setError(null);

    return () => {
      stopFallbackPlayback(true);
      if (fallbackCtxRef.current && fallbackCtxRef.current.state !== 'closed') {
        fallbackCtxRef.current.close().catch(() => undefined);
        fallbackCtxRef.current = null;
      }
    };
    // Only reset playback engine when src changes — never reload on minor durationHint updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    if (duration <= 0 && durationHint && Number.isFinite(durationHint) && durationHint > 0) {
      setDuration(durationHint);
    }
  }, [durationHint, duration]);

  const startFallbackPlayback = async (startOffsetSec: number) => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setError('Audio playback is not supported in this browser.');
      return;
    }

    if (!fallbackCtxRef.current || fallbackCtxRef.current.state === 'closed') {
      fallbackCtxRef.current = new AudioCtx();
    }
    const ctx = fallbackCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (!fallbackBufferRef.current) {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const arrayBuf = await response.arrayBuffer();
      fallbackBufferRef.current = await ctx.decodeAudioData(arrayBuf.slice(0));
      setDuration(fallbackBufferRef.current.duration);
    }

    const buf = fallbackBufferRef.current;
    const clampedOffset = Math.max(0, Math.min(startOffsetSec, Math.max(0, buf.duration - 0.01)));
    stopFallbackPlayback(false);

    const source = ctx.createBufferSource();
    source.buffer = buf;

    const gain = ctx.createGain();
    gain.gain.value = muted ? 0 : 1;
    source.connect(gain);
    gain.connect(ctx.destination);

    fallbackSourceRef.current = source;
    fallbackGainRef.current = gain;
    fallbackOffsetRef.current = clampedOffset;
    fallbackStartRef.current = ctx.currentTime;

    source.onended = () => {
      if (fallbackTimerRef.current !== null) {
        window.clearInterval(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      fallbackSourceRef.current = null;
      fallbackOffsetRef.current = 0;
      setPlaying(false);
      setCurrentTime(0);
    };

    source.start(0, clampedOffset);
    usingFallbackRef.current = true;
    setPlaying(true);
    setError(null);

    fallbackTimerRef.current = window.setInterval(() => {
      const elapsed = ctx.currentTime - fallbackStartRef.current + fallbackOffsetRef.current;
      setCurrentTime(Math.min(buf.duration, elapsed));
    }, 60);
  };

  const togglePlay = async () => {
    if (playing) {
      if (usingFallbackRef.current) {
        const ctx = fallbackCtxRef.current;
        if (ctx) {
          fallbackOffsetRef.current += ctx.currentTime - fallbackStartRef.current;
        }
        stopFallbackPlayback(false);
        setPlaying(false);
      } else {
        audioRef.current?.pause();
        setPlaying(false);
      }
      return;
    }

    // Try native <audio> element first unless we already fell back to Web Audio
    if (!usingFallbackRef.current && audioRef.current) {
      try {
        audioRef.current.muted = muted;
        await audioRef.current.play();
        setPlaying(true);
        setError(null);
        return;
      } catch {
        // Fall through to Web Audio API fallback playback
      }
    }

    try {
      await startFallbackPlayback(currentTime);
    } catch {
      setError('Audio preview could not be played in this browser.');
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
    if (fallbackGainRef.current) fallbackGainRef.current.gain.value = next ? 0 : 1;
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    setCurrentTime(next);
    if (usingFallbackRef.current) {
      fallbackOffsetRef.current = next;
      if (playing) {
        startFallbackPlayback(next).catch(() => undefined);
      }
    } else if (audioRef.current) {
      try {
        if (Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
          audioRef.current.currentTime = next;
        }
      } catch {
        // Ignore unseekable stream errors
      }
    }
  };

  const effectiveDuration = Number.isFinite(duration) && duration > 0 ? duration : durationHint ?? 0;

  return (
    <div className="glass-subtle rounded-xl px-4 py-3 flex items-center gap-3.5">
      <audio
        key={src}
        ref={audioRef}
        src={src}
        preload="auto"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          setError(null);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          if (!usingFallbackRef.current) setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          if (!usingFallbackRef.current) {
            setPlaying(false);
            setCurrentTime(0);
          }
        }}
        onError={() => {
          // Silently switch to Web Audio API fallback when user clicks play
          usingFallbackRef.current = true;
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause audio' : 'Play audio'}
        className="w-10 h-10 rounded-full shrink-0 flex items-center justify-center bg-gradient-to-br from-violet-600 to-blue-600 text-white hover:from-violet-500 hover:to-blue-500 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 cursor-pointer"
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        {label && (
          <div className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate mb-1">
            {label}
          </div>
        )}
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, effectiveDuration)}
            step={0.05}
            value={Math.min(currentTime, Math.max(0.1, effectiveDuration))}
            onChange={handleSeek}
            aria-label="Audio seek position"
            className="flex-1 h-1.5 accent-violet-500 cursor-pointer rounded-full bg-slate-200 dark:bg-slate-700"
          />
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {formatDuration(effectiveDuration)}
          </span>
        </div>
        {error && <p className="text-xs text-rose-500 mt-1">{error}</p>}
      </div>

      <button
        type="button"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>
    </div>
  );
}
