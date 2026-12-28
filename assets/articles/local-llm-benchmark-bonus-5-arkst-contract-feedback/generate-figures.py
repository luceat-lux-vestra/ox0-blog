"""Verify the reviewed Bonus 5 figures against the public aggregate.

Requires Python 3 and rsvg-convert from librsvg on the operator's PATH.
Run with python3; --output-dir can copy the verified reproductions to a new
directory. The reviewed PNGs beside this script are never overwritten.
"""

import argparse
import html
import json
import math
import os
import shutil
import subprocess
import tempfile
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
FIGURES = ("heldout-comparison.png", "public-progression.png", "cover.png")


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


def renderer_path():
    """Resolve the locally installed, operator-selected PATH executable."""
    command = shutil.which("rsvg-convert")
    if command is None:
        raise SystemExit("Figure reproduction requires rsvg-convert (librsvg).")
    renderer = Path(command).resolve(strict=True)
    if not renderer.is_file() or not os.access(renderer, os.X_OK):
        raise SystemExit("The resolved rsvg-convert is not an executable file.")
    return renderer


def render(renderer, output, name, height, parts):
    """Render a fixed SVG using the validated local renderer in temporary storage."""
    doc = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="{height}" '
        f'viewBox="0 0 1200 {height}">'
        + rect(0, 0, 1200, height, WHITE)
        + "".join(parts)
        + "</svg>"
    )
    svg = output / f"{name}.svg"
    svg.write_text(doc, encoding="utf-8")
    # Only a resolved local renderer and fixed options are executed; aggregate
    # text is escaped into an SVG in a newly created temporary directory.
    subprocess.run(
        [str(renderer), "--format=png", "--output", str(output / name), str(svg)],
        check=True,
        shell=False,
    )
    svg.unlink()


def verified_rows(data):
    """Validate the held-out feature totals, controls and score formula."""
    rows = [
        ("Glimmer GGUF", data["glimmer"]["primary"], TEAL),
        ("Sol High", data["sol_high"]["primary"], BLUE),
    ]
    for _, result, _ in rows:
        total = result["total"]
        passed = result["passed"]
        if (
            total != data["scoring"]["features"]
            or total != 24
            or result["controls_passed"] != result["controls_total"]
            or result["controls_total"] != data["scoring"]["controls_excluded_from_score"]
            or result["controls_total"] != 14
            or not 0 <= passed <= total
            or not math.isclose(result["score"], 100 * passed / total)
        ):
            raise ValueError("Held-out score or control counts disagree with the frozen contract.")
    return rows


def comparison(renderer, output, data):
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
    render(renderer, output, FIGURES[0], 635, parts)


def verified_progression(data):
    """Check the frozen public-stage and final regression invariants."""
    glimmer = data["glimmer"]
    stages = ("S4 attempt1", "S4 attempt2", "S4 qualified")
    rows = [row for row in glimmer["progression"] if row["stage"] in stages]
    if (
        [row["stage"] for row in rows] != list(stages)
        or [row["passed"] for row in rows] != [22, 24, 25]
        or any(row["executed"] != 25 or row["total"] != 25 for row in rows)
        or glimmer["public"]["passed"] != glimmer["public"]["total"]
        or glimmer["public"]["total"] != 25
    ):
        raise ValueError("Public progression disagrees with the frozen Bonus 5 stage results.")
    regression = glimmer["regression"]
    if (
        regression["passed"] != regression["executed"]
        or regression["executed"] != (
            regression["baseline_floor"] + regression["model_authored_additional"]
        )
        or regression["failed"] != 0
        or regression["ignored"] != 0
    ):
        raise ValueError("The final regression totals do not reconcile.")
    return rows


def progress(renderer, output, data):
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
    for index, (row, name) in enumerate(zip(rows, labels, strict=True)):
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
    render(renderer, output, FIGURES[1], 620, parts)


def cover(renderer, output, data):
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
    render(renderer, output, FIGURES[2], 800, parts)


def main():
    """Verify the reviewed images and optionally copy verified new files."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir", type=Path,
        help="Optional new directory for verified reproductions; never overwrite existing files."
    )
    args = parser.parse_args()
    data = json.loads((ROOT / "aggregate-metrics.json").read_text(encoding="utf-8"))
    verified_rows(data)
    verified_progression(data)
    renderer = renderer_path()
    with tempfile.TemporaryDirectory() as tmp:
        output = Path(tmp)
        comparison(renderer, output, data)
        progress(renderer, output, data)
        cover(renderer, output, data)
        for name in FIGURES:
            if (output / name).read_bytes() != (ROOT / name).read_bytes():
                raise ValueError(f"Reproduction differs from the reviewed figure: {name}")
        if args.output_dir is not None:
            args.output_dir.mkdir(parents=True, exist_ok=False)
            for name in FIGURES:
                shutil.copyfile(output / name, args.output_dir / name)
    print("Verified three byte-identical Bonus 5 figures.")


if __name__ == "__main__":
    main()
