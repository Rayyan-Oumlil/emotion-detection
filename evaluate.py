"""Measures how often the deployed predictor is right, emotion by emotion.

    python evaluate.py <folder> [--out web/static/accuracy.json]

<folder> holds one subfolder of face pictures per emotion. Use the FER2013 *test* pictures: the
model was trained on the training ones, and scoring it on those says nothing about new faces.
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent / "web"))
from predictor import EMOTIONS, EmotionPredictor  # noqa: E402


def answers(predictor: EmotionPredictor, folder: Path) -> Counter:
    said: Counter = Counter()
    for path in sorted(folder.iterdir()):
        face = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        if face is None:
            raise ValueError(f"{path} is not a picture")
        probabilities = predictor.classify(face)
        said[max(probabilities, key=probabilities.get)] += 1
    if not said:
        raise ValueError(f"{folder} is empty")
    return said


def summary(said: dict[str, Counter]) -> dict:
    """Per emotion: pictures shown, percent right, and the wrong answer given most."""
    rows = []
    for emotion, counts in said.items():
        shown = counts.total()
        wrong = Counter({e: n for e, n in counts.items() if e != emotion})
        mistake, times = wrong.most_common(1)[0] if wrong else (None, 0)
        rows.append({"emotion": emotion, "shown": shown, "right": round(100 * counts[emotion] / shown),
                     "mistake": mistake, "mistakeRate": round(100 * times / shown)})
    shown = sum(c.total() for c in said.values())
    return {"shown": shown, "right": round(100 * sum(c[e] for e, c in said.items()) / shown),
            "emotions": sorted(rows, key=lambda r: -r["right"])}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    predictor = EmotionPredictor()
    text = json.dumps(summary({e: answers(predictor, args.folder / e) for e in EMOTIONS}), indent=1)
    print(text)
    if args.out:
        args.out.write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
