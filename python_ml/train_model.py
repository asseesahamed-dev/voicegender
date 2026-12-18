"""Train and evaluate Voice Gender Recognition models with Scikit-learn.

Expected dataset directory layout:
    dataset/
      male/    (*.wav, *.mp3, *.flac, *.ogg)
      female/  (*.wav, *.mp3, *.flac, *.ogg)

Usage:
    python train_model.py --data-dir ./dataset --out-dir ./artifacts
"""

from __future__ import annotations

import argparse
from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from feature_extraction import FEATURE_NAMES, extract_features

AUDIO_EXTS = {".wav", ".mp3", ".ogg", ".flac", ".m4a", ".webm"}


def build_feature_table(data_dir: Path) -> pd.DataFrame:
    rows = []
    for label_name, label_val in [("male", 0), ("female", 1)]:
        class_dir = data_dir / label_name
        if not class_dir.exists():
            raise FileNotFoundError(f"Missing folder: {class_dir}")
        for audio_path in sorted(class_dir.rglob("*")):
            if audio_path.suffix.lower() not in AUDIO_EXTS:
                continue
            try:
                feats = extract_features(str(audio_path))
                row = {name: feats["featureVector"][i] for i, name in enumerate(FEATURE_NAMES)}
                row["label"] = label_val
                row["file"] = str(audio_path)
                rows.append(row)
            except ValueError as exc:
                print(f"[SKIP] {audio_path.name}: {exc}")
    if not rows:
        raise RuntimeError("No valid labeled audio samples were extracted.")
    return pd.DataFrame(rows)


def evaluate_model(name: str, model, X_test: np.ndarray, y_test: np.ndarray) -> dict:
    probs = model.predict_proba(X_test)[:, 1]
    preds = (probs >= 0.5).astype(int)
    cm = confusion_matrix(y_test, preds, labels=[0, 1])
    print(f"\n=== {name} ===")
    print(classification_report(y_test, preds, target_names=["Male", "Female"], digits=4))
    print("Confusion Matrix [[TN, FP], [FN, TP]]:\n", cm)
    return {
        "name": name,
        "accuracy": round(float(accuracy_score(y_test, preds)) * 100, 2),
        "precision": round(float(precision_score(y_test, preds)) * 100, 2),
        "recall": round(float(recall_score(y_test, preds)) * 100, 2),
        "f1Score": round(float(f1_score(y_test, preds)) * 100, 2),
        "rocAuc": round(float(roc_auc_score(y_test, probs)), 4),
        "brierScore": round(float(brier_score_loss(y_test, probs)), 4),
        "confusionMatrix": cm.tolist(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Voice Gender Recognition classifiers.")
    parser.add_argument("--data-dir", type=Path, required=True, help="Folder with male/ and female/ subfolders")
    parser.add_argument("--out-dir", type=Path, default=Path("./artifacts"), help="Output directory for Joblib models")
    args = parser.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    df = build_feature_table(args.data_dir)
    df.to_csv(args.out_dir / "extracted_features.csv", index=False)

    X = df[FEATURE_NAMES].to_numpy(dtype=np.float64)
    y = df["label"].to_numpy(dtype=np.int64)

    # Stratified train/test split prevents class imbalance and data leakage
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, random_state=42, stratify=y
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

    rf_pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", CalibratedClassifierCV(
            RandomForestClassifier(
                n_estimators=200,
                max_depth=12,
                min_samples_leaf=2,
                random_state=42,
                class_weight="balanced",
            ),
            method="sigmoid",
            cv=cv,
        )),
    ])

    svm_pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", SVC(C=2.0, kernel="rbf", probability=True, random_state=42, class_weight="balanced")),
    ])

    logreg_pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(C=1.0, max_iter=1000, random_state=42, class_weight="balanced")),
    ])

    rf_pipeline.fit(X_train, y_train)
    svm_pipeline.fit(X_train, y_train)
    logreg_pipeline.fit(X_train, y_train)

    report = {
        "trainSamples": int(len(X_train)),
        "testSamples": int(len(X_test)),
        "featureNames": FEATURE_NAMES,
        "models": [
            evaluate_model("Random Forest (Platt Calibrated)", rf_pipeline, X_test, y_test),
            evaluate_model("SVM (RBF Kernel)", svm_pipeline, X_test, y_test),
            evaluate_model("Logistic Regression", logreg_pipeline, X_test, y_test),
        ],
    }

    joblib.dump(rf_pipeline, args.out_dir / "voice_gender_rf.joblib")
    joblib.dump(svm_pipeline, args.out_dir / "voice_gender_svm.joblib")
    joblib.dump(logreg_pipeline, args.out_dir / "voice_gender_logreg.joblib")
    (args.out_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSaved Joblib artifacts and report to {args.out_dir.resolve()}")


if __name__ == "__main__":
    main()
