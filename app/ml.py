import os
import tempfile
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold, cross_val_score
from sklearn.pipeline import Pipeline, make_pipeline

from app import config
from app.data import base_rows

_cache: tuple[int, Pipeline] | None = None


def build() -> Pipeline:
    # Character n-grams tolerate spelling variations in Egyptian Arabic
    return make_pipeline(
        TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4)),
        LogisticRegression(C=10, max_iter=1000),
    )


def train(corrections: list[tuple[str, str]] = []) -> dict[str, float]:
    rows = base_rows()
    # Human corrections outweigh synthetic data, so repeat them
    rows += [(text, category, text) for text, category in corrections for _ in range(5)]
    texts, labels, groups = map(list, zip(*rows))

    # Evaluate on unseen sentences, not just other variants of training sentences
    scores = cross_val_score(build(), texts, labels, groups=groups, cv=GroupKFold(5))
    model = build().fit(texts, labels)

    path = Path(config.MODEL_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    os.close(fd)
    joblib.dump(model, tmp)
    os.replace(tmp, path)  # atomic swap while the API is running
    return {"cv_accuracy": float(scores.mean()), "rows": len(rows), "corrections": len(corrections)}


def predict(text: str) -> tuple[str, float]:
    global _cache
    mtime = os.stat(config.MODEL_PATH).st_mtime_ns
    if _cache is None or _cache[0] != mtime:  # reload if the model file changed
        _cache = (mtime, joblib.load(config.MODEL_PATH))
    model = _cache[1]
    probs = model.predict_proba([text])[0]
    best = probs.argmax()
    return str(model.classes_[best]), float(probs[best])
