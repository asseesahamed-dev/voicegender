# VoxSense Studio — Voice Gender Recognition Web Application

A full-stack acoustic signal processing and machine learning application that analyzes recorded or uploaded human voice samples and predicts **Male** or **Female** vocal-range categories using calibrated classification models.

## Live Demo

- **Public App:** [https://ais-pre-pbbve5hdrlfthjkco5vzwf-745252652609.asia-southeast1.run.app](https://ais-pre-pbbve5hdrlfthjkco5vzwf-745252652609.asia-southeast1.run.app)

## Features

- **Audio Input**
  - Direct browser microphone recording (Web Audio API captured as 16 kHz mono 16-bit PCM `WAV` with `AnalyserNode` live waveform monitor) with Start, Pause, Resume, Stop, input level meter, playback preview, and Re-record controls.
  - Drag-and-drop or file browser upload for `WAV`, `MP3`, `M4A`, `MP4`, `OGG`, `WEBM`, `FLAC`, and `AAC` (up to 20 MB / 120 seconds).
  - Server-side FFmpeg decoding into 16 kHz mono 32-bit float PCM and normalized seekable WAV playback.
- **Acoustic Feature Extraction (25 features)**
  - Fundamental frequency (F0 / Pitch): mean, median, 5th–95th percentile range, standard deviation, and voiced ratio via the **YIN** pitch detection algorithm with parabolic interpolation.
  - Perturbation & voice quality: local **Jitter (%)**, local **Shimmer (%)**, **Harmonic-to-Noise Ratio (HNR dB)**, estimated SNR, and clipping ratio.
  - Spectral descriptors (Radix-2 Cooley-Tukey FFT): Spectral Centroid, Bandwidth, Rolloff (85%), Spectral Flatness, average log-magnitude spectrum, and STFT Spectrogram heatmap.
  - **13 MFCCs** computed via a 26-band triangular Mel filterbank (80–7600 Hz) + DCT-II.
  - Temporal & energy features: Zero-Crossing Rate (ZCR), RMS energy, and dBFS intensity.
- **Audio Quality Gate**
  - Automatically rejects audio that is too short (`< 0.6s`), nearly silent, lacks voiced speech, severely clipped, or excessively noisy (`SNR < 6 dB` & `HNR < 4 dB`), prompting the user for a cleaner recording rather than emitting unreliable guesses.
- **Calibrated Machine Learning Classification**
  - **Primary Model**: Random Forest (65 Gini trees, bootstrap sampling, `√d` feature subsampling) with **Out-of-Bag Platt sigmoid calibration**.
  - **Comparison Models**: RBF-kernel Support Vector Machine (SMO) and L2-regularized Logistic Regression.
  - Strict zero-leakage stratified 75/25 train/test split (`StandardScaler` fit on training fold only).
  - Real held-out Accuracy, Precision, Recall, F1-score, ROC-AUC, Brier Score, Confusion Matrix, and Gini feature importances.
  - Live dataset expansion: upload labeled Male/Female recordings and retrain all three models directly from the dashboard.
- **Visualizations & Results Dashboard**
  - Interactive audio waveform, F0 pitch contour, FFT frequency spectrum, 13-coefficient MFCC bar chart, STFT spectrogram canvas with hover probe, classifier comparison chart, and 2×2 confusion matrix.
  - Complete **Analysis History** with category filters (`All`, `Male`, `Female`, `Rejected`), search, playback streaming, deletion, and CSV export.
- **Dual Light & Dark Theme** with purple and electric blue accents.

## Project Structure

```text
├── server.ts                    # Express full-stack server + REST API + Vite middleware
├── server/
│   ├── dsp.ts                   # FFmpeg decoder, YIN F0, Jitter/Shimmer/HNR, FFT, MFCC, quality gate
│   ├── dataset.ts               # Physically modeled glottal-source + 4-formant speech synthesizer
│   ├── ml.ts                    # Random Forest, RBF-SVM, Logistic Regression, Platt calibration
│   └── storage.ts               # UUID-confined audio storage, history persistence, safe CSV export
├── src/
│   ├── types.ts                 # Shared TypeScript interfaces
│   ├── utils/
│   │   ├── api.ts               # Typed API client and formatting helpers
│   │   └── wavRecorder.ts       # Browser 16-bit PCM WAV encoder & resampler
│   ├── components/
│   │   ├── AudioPlayer.tsx      # Dual-engine HTML5 + Web Audio fallback player
│   │   ├── SpectrogramCanvas.tsx# High-DPI STFT spectrogram with hover coordinate probe
│   │   ├── ChartsPanel.tsx      # Recharts waveform, pitch, spectrum, MFCC, metrics & confusion matrix
│   │   ├── HomeDashboard.tsx    # Overview, reference WAV tests, ML evaluation & live retraining
│   │   ├── RecordingStudio.tsx  # Live microphone capture studio
│   │   ├── AudioUpload.tsx      # Drag-and-drop upload & sample WAV downloads
│   │   ├── VoiceAnalysis.tsx    # Deep acoustic feature breakdown & spectrograms
│   │   ├── PredictionResults.tsx# Calibrated prediction, consensus & acoustic drivers
│   │   └── AnalysisHistory.tsx  # Searchable history table, filters & CSV export
│   ├── App.tsx                  # Shell, navigation, dual-theme toggle & state orchestration
│   └── index.css                # Tailwind v4 tokens & glassmorphism styles
├── python_ml/                   # Equivalent Python / Librosa / Scikit-learn / Flask reference stack
│   ├── requirements.txt
│   ├── feature_extraction.py
│   ├── train_model.py           # Trains & evaluates RF, SVM, LogReg and saves .joblib artifacts
│   └── app.py                   # Flask REST API loading the trained Joblib models
└── README.md
```

## Running the Live Web Application

Prerequisites: Node.js 20+ and `ffmpeg` available on `PATH`.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

To build for production:

```bash
npm run build
npm start
```

## Training & Running the Python / Scikit-Learn Backend

The repository also includes a standalone Python package (`python_ml/`) using **Librosa**, **NumPy**, **Pandas**, **Scikit-learn**, **Joblib**, and **Flask** for training on large labeled human voice datasets (such as Mozilla Common Voice, RAVDESS, or VoxForge).

1. Organize labeled audio clips into folders:

```text
python_ml/dataset/
├── male/
│   ├── speaker_001.wav
│   └── speaker_002.mp3
└── female/
    ├── speaker_101.wav
    └── speaker_102.mp3
```

2. Install dependencies, train, and save Joblib artifacts:

```bash
cd python_ml
pip install -r requirements.txt
python train_model.py --data-dir ./dataset --out-dir ./artifacts
```

3. Start the Flask prediction server:

```bash
python app.py
```

## Dataset Transparency Note

Out of the box (in environments without bundled third-party voice corpora), the Node.js backend bootstraps its initial model using a **240-sample physically modeled acoustic speech corpus** (Rosenberg glottal excitation source + 4 cascaded Peterson & Barney formant resonators with overlapping tenor/contralto pitch and formant ranges), processed through the exact same FFmpeg/YIN/FFT/MFCC extraction pipeline used for user audio. For real-world deployment or academic benchmarking, contribute real labeled recordings via **Home Dashboard → Dataset & Live Retraining** or train with `python_ml/train_model.py` on a real human speech corpus.

## API Endpoints

- `GET /api/model/metrics` — Held-out model evaluation metrics, confusion matrices, and feature importances.
- `POST /api/model/retrain` — Retrain Random Forest, RBF-SVM, and Logistic Regression on current corpus + user samples.
- `POST /api/model/add-sample` — Upload a labeled `Male`/`Female` audio clip (`multipart/form-data`) and retrain.
- `DELETE /api/model/custom-samples` — Reset dataset to the 240-sample baseline.
- `POST /api/analyze` — Analyze an uploaded or recorded audio clip (`multipart/form-data`, field `audio`).
- `POST /api/analyze-sample/:kind` — Synthesize & analyze a reference clip (`male`, `female`, `ambiguous`, `noisy`).
- `GET /api/sample-audio/:kind` — Download a reference WAV file.
- `GET /api/history` — Fetch saved analysis records.
- `GET /api/history/export` — Export history as CSV.
- `GET /api/history/:id/audio` — Stream saved audio with HTTP byte-range support.
- `DELETE /api/history/:id` — Delete one record and its audio file.
- `DELETE /api/history` — Clear all history records.

## Ethical Scope

VoxSense estimates statistical acoustic patterns associated with male and female vocal frequency ranges. Pitch and timbre vary widely across individuals and cannot determine a person's personal gender identity.
