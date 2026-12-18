"""Acoustic feature extraction using Librosa and NumPy.

Extracts 25 features matching the VoxSense web backend:
- Pitch / F0 statistics (mean, median, std)
- Voice perturbation proxies (jitter %, shimmer %, HNR dB)
- Spectral descriptors (centroid, bandwidth, rolloff, flatness)
- Temporal / energy features (ZCR, RMS energy)
- 13 Mel-Frequency Cepstral Coefficients (MFCC 1..13)
"""

from __future__ import annotations

import numpy as np
import librosa

SAMPLE_RATE = 16000
MAX_DURATION_SEC = 120.0

FEATURE_NAMES = [
    "meanPitch",
    "medianPitch",
    "pitchStd",
    "jitterPercent",
    "shimmerPercent",
    "hnrDb",
    "spectralCentroid",
    "spectralBandwidth",
    "spectralRolloff",
    "spectralFlatness",
    "zcr",
    "rmsEnergy",
    *[f"mfcc{i}" for i in range(1, 14)],
]


def _estimate_jitter_shimmer_hnr(
    y: np.ndarray,
    sr: int,
    f0: np.ndarray,
    frame_length: int = 1024,
    hop_length: int = 256,
) -> tuple[float, float, float]:
    voiced_idx = np.where(~np.isnan(f0) & (f0 > 55) & (f0 < 400))[0]
    if len(voiced_idx) < 3:
        return 0.0, 0.0, 0.0

    periods = 1.0 / f0[voiced_idx]
    period_diffs = np.abs(np.diff(periods))
    valid = period_diffs / ((periods[:-1] + periods[1:]) / 2.0) < 0.2
    jitter_pct = (
        float(np.sum(period_diffs[valid]) / np.sum((periods[:-1] + periods[1:])[valid] / 2.0) * 100.0)
        if np.any(valid)
        else 0.0
    )

    amps = []
    hnrs = []
    for idx in voiced_idx:
        start = idx * hop_length
        frame = y[start : start + frame_length]
        if len(frame) < frame_length:
            continue
        amps.append(float(np.max(np.abs(frame))))
        tau = int(round(sr / f0[idx]))
        if 2 <= tau < frame_length // 2:
            a = frame[: frame_length // 2]
            b = frame[tau : tau + frame_length // 2]
            denom = float(np.sqrt(np.sum(a * a) * np.sum(b * b)) + 1e-12)
            r = float(np.clip(np.sum(a * b) / denom, 0.01, 0.996))
            hnrs.append(10.0 * np.log10(r / (1.0 - r)))

    shimmer_pct = 0.0
    if len(amps) >= 3:
        arr = np.array(amps)
        diff = np.abs(np.diff(arr))
        avg = (arr[:-1] + arr[1:]) / 2.0
        shimmer_pct = float(np.sum(diff) / (np.sum(avg) + 1e-12) * 100.0)

    hnr_db = float(np.mean(hnrs)) if hnrs else 0.0
    return (
        min(10.0, jitter_pct),
        min(25.0, shimmer_pct),
        float(np.clip(hnr_db, -5.0, 35.0)),
    )


def extract_features(audio_path: str) -> dict:
    """Loads an audio file and returns acoustic features + quality gate status."""
    y, sr = librosa.load(audio_path, sr=SAMPLE_RATE, mono=True, duration=MAX_DURATION_SEC)
    y = y - float(np.mean(y))
    duration = len(y) / sr

    if duration < 0.6:
        raise ValueError(f"Audio is too short ({duration:.2f}s). Provide at least 1s of speech.")

    rms_frames = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    global_rms = float(np.sqrt(np.mean(y * y)))
    peak = float(np.max(np.abs(y))) if len(y) > 0 else 0.0

    if peak < 0.008 or global_rms < 0.002:
        raise ValueError("Audio appears nearly silent. Please check microphone gain.")

    noise_floor = float(max(1e-5, np.quantile(rms_frames, 0.12)))
    signal_level = float(max(1e-5, np.quantile(rms_frames, 0.85)))
    snr_db = float(np.clip(20.0 * np.log10(signal_level / noise_floor), -5.0, 60.0))

    f0, voiced_flag, _ = librosa.pyin(
        y,
        fmin=60.0,
        fmax=400.0,
        sr=sr,
        frame_length=1024,
        hop_length=256,
    )
    voiced_f0 = f0[~np.isnan(f0)]
    voiced_ratio = float(len(voiced_f0) / max(1, len(f0)))
    voiced_duration = voiced_ratio * duration

    if voiced_duration < 0.28 or voiced_ratio < 0.10 or len(voiced_f0) < 5:
        raise ValueError("Insufficient voiced human speech detected.")

    jitter_pct, shimmer_pct, hnr_db = _estimate_jitter_shimmer_hnr(y, sr, f0)
    if snr_db < 6.0 and hnr_db < 4.0:
        raise ValueError(f"Background noise is too high (SNR {snr_db:.1f} dB, HNR {hnr_db:.1f} dB).")

    y_pre = librosa.effects.preemphasis(y)
    centroid = float(np.mean(librosa.feature.spectral_centroid(y=y_pre, sr=sr)))
    bandwidth = float(np.mean(librosa.feature.spectral_bandwidth(y=y_pre, sr=sr)))
    rolloff = float(np.mean(librosa.feature.spectral_rolloff(y=y_pre, sr=sr, roll_percent=0.85)))
    flatness = float(np.mean(librosa.feature.spectral_flatness(y=y_pre)))
    zcr = float(np.mean(librosa.feature.zero_crossing_rate(y)))
    mfccs = librosa.feature.mfcc(y=y_pre, sr=sr, n_mfcc=13, n_mels=26, fmin=80, fmax=7600)
    mfcc_means = [float(np.mean(row)) for row in mfccs]

    vector = [
        float(np.mean(voiced_f0)),
        float(np.median(voiced_f0)),
        float(np.std(voiced_f0)),
        jitter_pct,
        shimmer_pct,
        hnr_db,
        centroid,
        bandwidth,
        rolloff,
        flatness,
        zcr,
        global_rms,
        *mfcc_means,
    ]

    return {
        "durationSec": round(duration, 2),
        "voicedDurationSec": round(voiced_duration, 2),
        "voicedRatio": round(voiced_ratio, 3),
        "snrDb": round(snr_db, 1),
        "meanPitch": round(vector[0], 1),
        "medianPitch": round(vector[1], 1),
        "pitchStd": round(vector[2], 1),
        "jitterPercent": round(vector[3], 3),
        "shimmerPercent": round(vector[4], 3),
        "hnrDb": round(vector[5], 2),
        "spectralCentroid": round(centroid, 1),
        "spectralBandwidth": round(bandwidth, 1),
        "spectralRolloff": round(rolloff, 1),
        "spectralFlatness": round(flatness, 4),
        "zcr": round(zcr, 4),
        "rmsEnergy": round(global_rms, 4),
        "mfcc": [round(m, 4) for m in mfcc_means],
        "featureVector": vector,
    }
