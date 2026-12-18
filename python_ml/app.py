"""Flask REST API serving the trained Joblib Voice Gender Recognition models.

Usage:
    python app.py
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

import joblib
import numpy as np
from flask import Flask, jsonify, request
from flask_cors import CORS

from feature_extraction import extract_features

ARTIFACTS_DIR = Path(__file__).parent / "artifacts"
RF_PATH = ARTIFACTS_DIR / "voice_gender_rf.joblib"
SVM_PATH = ARTIFACTS_DIR / "voice_gender_svm.joblib"
LOGREG_PATH = ARTIFACTS_DIR / "voice_gender_logreg.joblib"
REPORT_PATH = ARTIFACTS_DIR / "evaluation_report.json"

ALLOWED_EXTS = {".wav", ".mp3", ".ogg", ".flac", ".m4a", ".webm"}
MAX_CONTENT_LENGTH = 20 * 1024 * 1024  # 20 MB

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH
CORS(app)

rf_model = joblib.load(RF_PATH) if RF_PATH.exists() else None
svm_model = joblib.load(SVM_PATH) if SVM_PATH.exists() else None
logreg_model = joblib.load(LOGREG_PATH) if LOGREG_PATH.exists() else None


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "modelLoaded": rf_model is not None})


@app.get("/api/model/metrics")
def model_metrics():
    if not REPORT_PATH.exists():
        return jsonify({"error": "No trained model report found. Run train_model.py first."}), 404
    return jsonify(json.loads(REPORT_PATH.read_text(encoding="utf-8")))


@app.post("/api/analyze")
def analyze_audio():
    if rf_model is None:
        return jsonify({"error": "Model not loaded. Train first using python train_model.py."}), 503

    uploaded = request.files.get("audio")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "Attach an audio file under the 'audio' field."}), 400

    ext = Path(uploaded.filename).suffix.lower()
    if ext not in ALLOWED_EXTS:
        return jsonify({"error": f"Unsupported file extension '{ext}'."}), 400

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            uploaded.save(tmp)
            tmp_path = tmp.name

        feats = extract_features(tmp_path)
        X = np.array([feats["featureVector"]], dtype=np.float64)

        rf_prob_f = float(rf_model.predict_proba(X)[0, 1])
        pred_label = "Female" if rf_prob_f >= 0.5 else "Male"
        confidence = max(rf_prob_f, 1.0 - rf_prob_f) * 100.0

        votes = [
            {
                "model": "Random Forest",
                "prediction": pred_label,
                "probabilityFemale": round(rf_prob_f * 100.0, 1),
                "confidence": round(confidence, 1),
            }
        ]
        for label, mdl in [("SVM (RBF)", svm_model), ("Logistic Regression", logreg_model)]:
            if mdl is not None:
                p_f = float(mdl.predict_proba(X)[0, 1])
                votes.append(
                    {
                        "model": label,
                        "prediction": "Female" if p_f >= 0.5 else "Male",
                        "probabilityFemale": round(p_f * 100.0, 1),
                        "confidence": round(max(p_f, 1.0 - p_f) * 100.0, 1),
                    }
                )

        return jsonify(
            {
                "features": feats,
                "prediction": {
                    "predictedGender": pred_label,
                    "confidence": round(confidence, 1),
                    "probabilityFemale": round(rf_prob_f * 100.0, 1),
                    "probabilityMale": round((1.0 - rf_prob_f) * 100.0, 1),
                    "modelVotes": votes,
                },
            }
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 422
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
