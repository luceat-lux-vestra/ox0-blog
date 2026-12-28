"""Reproduce the SVG source of one reviewed Bonus 5 figure.

Requires Python 3.8+; emit a selected figure's validated SVG to standard output.
For PNG reproduction, the operator needs librsvg's rsvg-convert. For example:
    python3 generate-figures.py cover | rsvg-convert --format=png
Redirect the PNG stream to a new file and compare it with the reviewed PNG.
This script never runs another process or writes any file.
"""

import argparse
import html
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NAVY = "#142D46"
MUTED = "#52657A"
BLUE = "#295FE2"
TEAL = "#008A73"
ORANGE = "#C45018"
LINE = "#E6EDF5"
WHITE = "#FFFFFF"
BACKGROUND = "#F7F9FC"



def text(x, y, value, size=25, fill=NAVY, weight=400, anchor="start"):
    """Create an SVG text element with escaped label content."""
    return (
        f'<text x="{x}" y="{y}" font-family="Arial,sans-serif" font-size="{size}" '
        f'fill="{fill}" font-weight="{weight}" text-anchor="{anchor}">'
        f"{html.escape(str(value))}</text>"
    )


def rect(x, y, width, height, color, radius=0, stroke=None):
    """Create an SVG rectangle with the specified fill and optional stroke."""
    extra = f' stroke="{stroke}" stroke-width="2"' if stroke else ""
    return (
        f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="{radius}" '
        f'fill="{color}"{extra}/>'
    )


def render(height, parts):
    """Create an SVG document without performing filesystem or process writes."""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="{height}" '
        f'viewBox="0 0 1200 {height}">'
        + rect(0, 0, 1200, height, WHITE)
        + "".join(parts)
        + "</svg>"
    )


def verify_counts(*values):
    """Reject fractional, boolean, negative or non-numeric case counters."""
    if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
        raise TypeError("Case counts must be integers.")
    if any(value < 0 for value in values):
        raise ValueError("Case counts must be nonnegative.")


def verified_rows(data):
    """Validate the held-out feature totals, controls and score formula."""
    rows = [
        ("Glimmer GGUF", data["glimmer"]["primary"], TEAL),
        ("Sol High", data["sol_high"]["primary"], BLUE),
    ]
    expected = data["scoring"]
    verify_counts(expected["features"], expected["controls_excluded_from_score"])
    if expected["features"] != 24 or expected["controls_excluded_from_score"] != 14:
        raise ValueError("Held-out scoring does not match the frozen Bonus 5 contract.")
    for _, result, _ in rows:
        verify_feature_score(result, expected["features"], expected["controls_excluded_from_score"])
    return rows


def verify_feature_score(result, total, controls):
    """Check one feature-count total, the control count, and score arithmetic."""
    verify_counts(total, controls, result["total"], result["controls_total"],
                  result["controls_passed"], result["passed"])
    if result["total"] != total or result["controls_total"] != controls:
        raise ValueError("Held-out feature or control total disagrees with the frozen contract.")
    if result["controls_passed"] != controls:
        raise ValueError("The required control cases did not all pass.")
    passed = result["passed"]
    score = result["score"]
    if isinstance(score, bool) or not isinstance(score, (int, float)):
        raise TypeError("The held-out score must be numeric.")
    if not 0 <= passed <= total or not math.isclose(score, 100 * passed / total):
        raise ValueError("Held-out score does not match the feature cases passed.")


def comparison(data):
    """Render the two independently evaluated feature-score bars."""
    rows = verified_rows(data)
    total = data["scoring"]["features"]
    controls = data["scoring"]["controls_excluded_from_score"]
    parts = [
        text(56, 64, "Independent held-out feature cases", 39, weight=700),
        text(
            56, 103,
            f"Same frozen task · {total} equally weighted cases · "
            f"{controls} controls excluded from score",
            23, MUTED,
        ),
    ]
    for index, (name, result, color) in enumerate(rows):
        y = 170 + index * 175
        passed = result["passed"]
        x0 = 380
        width = 610
        size = width * passed / total
        parts += [
            text(56, y + 24, name, 30, weight=700),
            text(56, y + 60, f"Controls {result['controls_passed']}/{controls} passed", 20, MUTED),
            rect(x0, y, width, 62, LINE, 8),
            rect(x0, y, size, 62, color, 8),
            text(x0 + size / 2, y + 41, f"{passed}/{total}", 28, WHITE, 700, "middle"),
            text(1142, y + 40, f"{result['score']:.2f}", 32, NAVY, 700, "end"),
        ]
        if passed < total:
            parts += [
                rect(x0 + size, y, width - size, 62, ORANGE, 0),
                text(
                    x0 + size + (width - size) / 2, y + 40, total - passed,
                    21, WHITE, 700, "middle",
                ),
            ]
        parts.append(text(x0, y + 100, "Feature cases passed", 20, MUTED))
    gap = abs(rows[1][1]["score"] - rows[0][1]["score"])
    parts += [
        rect(56, 530, 1088, 70, "#EBF6F6", 12),
        text(
            80, 571,
            f"{gap:.2f}-point task gap · different agent workflows; not a universal IQ score",
            24, NAVY, 700,
        ),
    ]
    return render(635, parts)


def verify_stage_counts(rows):
    """Check all observed public-stage count types and their bounds."""
    for row in rows:
        verify_counts(row["passed"], row["executed"], row["total"])
        if not row["passed"] <= row["executed"] <= row["total"]:
            raise ValueError("Public stage counts are out of order.")


def verify_qualified_stages(data):
    """Reconcile every qualified public stage with the frozen cumulative contract."""
    totals = data["public_cumulative_stage_totals"]
    verify_counts(*totals)
    if totals != [7, 13, 19, 25, 25]:
        raise ValueError("Public cumulative stage totals disagree with the frozen contract.")
    progression = data["glimmer"]["progression"]
    verify_stage_counts(progression)
    qualified = [row for row in progression
                 if row["stage"].endswith((" qualified", " requalified"))]
    stages = ("S1 qualified", "S2 qualified", "S3 qualified", "S3 requalified",
              "S4 qualified", "S5 qualified")
    if [row["stage"] for row in qualified] != list(stages):
        raise ValueError("The qualified public stage sequence is missing or reordered.")
    expected = totals[:3] + [totals[2]] + totals[3:]
    for row, total in zip(qualified, expected):
        if (row["passed"], row["executed"], row["total"]) != (total, total, total):
            raise ValueError("The qualified public stage totals do not reconcile.")
    verify_counts(qualified[-1]["regression_passed"])
    if qualified[-1]["regression_passed"] != data["glimmer"]["regression"]["passed"]:
        raise ValueError("The S5 regression summary disagrees with the final regression totals.")
    for model in ("glimmer", "sol_high"):
        public = data[model]["public"]
        verify_counts(public["passed"], public["total"])
        if public != {"passed": totals[-1], "total": totals[-1]}:
            raise ValueError("Both final public acceptance gates must pass all 25 cases.")


def verified_progression(data):
    """Validate the three displayed S4 measurements and their final public total."""
    glimmer = data["glimmer"]
    stages = ("S4 attempt1", "S4 attempt2", "S4 qualified")
    rows = [row for row in glimmer["progression"] if row["stage"] in stages]
    verify_stage_counts(rows)
    if [row["stage"] for row in rows] != list(stages):
        raise ValueError("The frozen Bonus 5 stage sequence is missing or reordered.")
    if [row["passed"] for row in rows] != [22, 24, 25]:
        raise ValueError("Public progression disagrees with the frozen Bonus 5 stage results.")
    if any(row["executed"] != 25 or row["total"] != 25 for row in rows):
        raise ValueError("The cumulative public gate must execute all 25 cases.")
    if glimmer["public"] != {"passed": 25, "total": 25}:
        raise ValueError("The final public acceptance gate must pass all 25 cases.")
    return rows


def verified_regression(regression, baseline):
    """Validate one model's final regression count and failure-free execution."""
    verify_counts(baseline, regression["baseline_floor"], regression["model_authored_additional"],
                  regression["passed"], regression["executed"], regression["failed"],
                  regression["ignored"])
    if baseline != 1992 or regression["baseline_floor"] != baseline:
        raise ValueError("The regression baseline disagrees with the shared frozen contract.")
    expected = regression["baseline_floor"] + regression["model_authored_additional"]
    if regression["passed"] != regression["executed"] or regression["executed"] != expected:
        raise ValueError("The final regression totals do not reconcile.")
    if regression["failed"] != 0 or regression["ignored"] != 0:
        raise ValueError("The final regression must have no failures or ignored tests.")
    return regression


def progress(data):
    """Render the measured improvements in cumulative public acceptance."""
    rows = verified_progression(data)
    total = data["glimmer"]["public"]["total"]
    regression = data["glimmer"]["regression"]
    parts = [
        text(56, 62, "Glimmer public acceptance · S4", 39, weight=700),
        text(
            56, 102, f"Fixed cumulative {total}-case gate · feedback and regression checks",
            23, MUTED,
        ),
    ]
    labels = ["Initial S4", "After feedback", "After S3 regression repair"]
    for index, (row, name) in enumerate(zip(rows, labels)):
        y = 166 + index * 110
        x0 = 400
        width = 592
        passed = row["passed"]
        good = passed / total * width
        parts += [
            text(56, y + 37, name, 25, weight=700),
            rect(x0, y, width, 54, LINE, 7),
            rect(x0, y, good, 54, TEAL, 7),
            text(x0 + good / 2, y + 35, f"{passed} passed", 25, WHITE, 700, "middle"),
            text(1142, y + 35, f"{passed}/{total}", 26, NAVY, 700, "end"),
        ]
        if passed < total:
            parts += [
                rect(x0 + good, y, width - good, 54, ORANGE, 0),
                text(
                    x0 + good + (width - good) / 2, y + 34, total - passed,
                    20, WHITE, 700, "middle",
                ),
            ]
    parts += [
        rect(56, 515, 1088, 74, "#EAF4FF", 10),
        text(
            80, 555,
            f"Final S5: {total}/{total} public + "
            f"{regression['passed']:,}/{regression['executed']:,} regression tests",
            26, NAVY, 700,
        ),
    ]
    return render(620, parts)


def cover(data):
    """Render the shared editorial cover with the observed score and regression counts."""
    glimmer = data["glimmer"]["primary"]
    sol = data["sol_high"]["primary"]
    regression = data["glimmer"]["regression"]
    parts = [
        rect(0, 0, 30, 800, BLUE),
        rect(56, 40, 1088, 720, BACKGROUND, 24),
        text(92, 132, "LOCAL LLM BENCHMARK · BONUS 05", 33, BLUE, 700),
        text(92, 246, "How close can", 78, NAVY, 700),
        text(92, 340, "a 30B model get?", 78, NAVY, 700),
        text(96, 397, "Real Rust project · frozen held-out evaluation", 31, MUTED),
    ]
    cells = [
        (
            "GLIMMER", f"{glimmer['score']:.2f}", TEAL,
            f"{glimmer['passed']}/{glimmer['total']} feature cases",
        ),
        ("SOL HIGH", f"{sol['score']:.0f}", BLUE, f"{sol['passed']}/{sol['total']} feature cases"),
        (
            "LOCAL GATE", f"{regression['passed']:,}/{regression['executed']:,}",
            NAVY, "regression tests passed",
        ),
    ]
    for index, (label, value, color, caption) in enumerate(cells):
        x = 94 + index * 342
        parts += [
            rect(x, 475, 320, 170, WHITE, 16, LINE),
            text(x + 160, 515, label, 23, color, 700, "middle"),
            text(x + 160, 582, value, 48 if index < 2 else 34, color, 700, "middle"),
            text(x + 160, 620, caption, 20, MUTED, 400, "middle"),
        ]
    parts.append(text(
        600, 716, "Same task · different agent workflows · task-specific scores",
        25, MUTED, 700, "middle",
    ))
    return render(800, parts)


def main():
    """Validate chart inputs and public/regression gate counts; emit selected SVG text."""
    figures = {
        "heldout-comparison": comparison,
        "public-progression": progress,
        "cover": cover,
    }
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("figure", choices=sorted(figures))
    args = parser.parse_args()
    data = json.loads((ROOT / "aggregate-metrics.json").read_text(encoding="utf-8"))
    verified_rows(data)
    verified_progression(data)
    verify_qualified_stages(data)
    baseline = data["regression_baseline_floor"]
    for model in ("glimmer", "sol_high"):
        verified_regression(data[model]["regression"], baseline)
    sys.stdout.buffer.write(figures[args.figure](data).encode("utf-8"))


if __name__ == "__main__":
    main()
