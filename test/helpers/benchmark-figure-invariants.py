"""Regression checks using the immutable public benchmark receipts."""
import copy
import hashlib
import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[2]
ARTICLE = "muse-glimmer-1-5-30b-livecodebench-pilot"
ASSETS = ROOT / "assets" / "articles" / ARTICLE
RECEIPTS = ROOT / "posts" / ARTICLE
HISTORICAL_SOURCE_DIGEST = "8a79d0ff6ba26bb04987ab58789285d75693c267ea08c0af96bec4fb26868f86"
PUBLISHED_DIGESTS = {
    "common-nine-source-lines.svg": "f20fd4d9508492c059b48c98db1f7f3800c3097fdd4a62961132647fff41ef24",
    "local-common23-request-cost.svg": "aebe11f794fd15ef8724552e25319208a8e60afa7e2dfc4f0e423f822e6baac9",
    "original-ten-outcomes.svg": "b86969e6ac16b872feba25b47eff70b7e2ba43d286a9e2e484ba7972d26a8b16",
    "published-aa-context.svg": "f3f8cd2bc75cc3d7abc08ef4d6d34bab5799994f100dd6a4093f0f357943eb8a",
}
# Byte-exact historical source from f45a3ab76716ac1281a71819d5d985ff75078171.
# A reference fixture (not a maintained generator) keeps this test independent
# of Git history and ensures archive/shallow checkouts have the same oracle.
HISTORICAL_SOURCE = (
    ROOT / "test" / "fixtures" / "benchmark-figure-generator-f45a3ab.py.reference"
).read_bytes()
if hashlib.sha256(HISTORICAL_SOURCE).hexdigest() != HISTORICAL_SOURCE_DIGEST:
    raise RuntimeError("Historical generator does not match the pinned source")


def load_figures(name, source):
    spec = importlib.util.spec_from_file_location(name, source)
    if spec is None:
        raise RuntimeError("Cannot load the benchmark figure generator")
    loader = spec.loader
    if loader is None:
        raise RuntimeError("Benchmark figure generator has no loader")
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def first_match(candidates, description):
    try:
        return next(candidates)
    except StopIteration as error:
        raise AssertionError(f"Missing benchmark fixture: {description}") from error


FIGURES = load_figures("benchmark_figures", ASSETS / "generate-benchmark-figures.py")
ORIGINAL = FIGURES.read(RECEIPTS, "frontier-original10-comparison-receipt.json")
REPRODUCTION = FIGURES.read(RECEIPTS, "reproduction-receipt.json")


class BenchmarkFigureInvariants(unittest.TestCase):
    def setUp(self):
        self.original = copy.deepcopy(ORIGINAL)
        self.reproduction = copy.deepcopy(REPRODUCTION)
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.workdir = pathlib.Path(temporary.name)
        self.out = self.workdir / "candidate"
        self.out.mkdir()

    def reject(self, expected_message, function, *inputs):
        with self.assertRaises(AssertionError) as caught:
            function(*inputs)
        self.assertEqual(str(caught.exception), expected_message)

    def test_valid_figure_bytes(self):
        # math.log10's last bit can differ between system libm implementations.
        # Compare against the verified historical generator on this exact
        # interpreter/mode, without relaxing byte equality or editing assets.
        historical_path = self.workdir / "historical_generator.py"
        historical_path.write_bytes(HISTORICAL_SOURCE)
        reference = load_figures("historical_figures", historical_path)
        reference_out = self.workdir / "reference"
        reference_out.mkdir()
        for generator, destination in ((FIGURES, self.out), (reference, reference_out)):
            original = copy.deepcopy(self.original)
            reproduction = copy.deepcopy(self.reproduction)
            generator.outcome_matrix(original, destination)
            generator.common_nine(original, destination)
            generator.paired_cost(reproduction, destination)
            generator.aa_context(reproduction, destination)
            self.assertEqual({entry.name for entry in destination.iterdir()},
                             set(PUBLISHED_DIGESTS))
        for name, digest in PUBLISHED_DIGESTS.items():
            self.assertEqual((self.out / name).read_bytes(),
                             (reference_out / name).read_bytes(), name)
            self.assertEqual(hashlib.sha256((ASSETS / name).read_bytes()).hexdigest(),
                             digest, name)

    def test_missing_fixture_match_fails(self):
        with self.assertRaisesRegex(AssertionError, "Missing benchmark fixture: absent"):
            first_match(iter(()), "absent")

    def test_fixed_data_cardinality(self):
        self.original["tasks"].pop()
        self.reject(
            "Original-ten task/model cardinality mismatch",
            FIGURES.fixed_data, self.original,
        )

    def test_tolerance_only_identity(self):
        row = first_match(
            (row for row in self.original["cases"]
             if row["contest_tolerance_diagnostic"]
             and row["contest_tolerance_diagnostic"]["result"] == "PASS"
             and row["strict"]["result"] != "PASS"),
            "tolerance-only result",
        )
        row["id"] = "wrong-id"
        self.reject("Unexpected tolerance-only task identity", FIGURES.outcome, row)

    def test_no_fenced_code_identity(self):
        row = first_match(
            (row for row in self.original["cases"]
             if row["strict"]["result"] == "no_fenced_code"),
            "no-fenced-code result",
        )
        row["strict"]["tests_executed"] = 1
        self.reject("Unexpected no-code task identity or test count", FIGURES.outcome, row)

    def test_strict_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["strict_passed"] += 1
        self.reject(
            "Strict summary does not match stored results",
            FIGURES.outcome_matrix, self.original, self.out,
        )

    def test_contest_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["spec_solved"] += 1
        self.reject(
            "Contest-aware summary does not match stored results",
            FIGURES.outcome_matrix, self.original, self.out,
        )

    def test_outcome_layout_bounds(self):
        rows, ids, ordered = FIGURES.fixed_data(self.original)
        # Inject a larger display ordering after the earlier cardinality check;
        # directly exercise the independently defensive layout invariant.
        with patch.object(FIGURES, "fixed_data", return_value=(rows, ids, ordered + ordered[:4])):
            self.reject(
                "Outcome matrix exceeds its viewport",
                FIGURES.outcome_matrix, self.original, self.out,
            )

    def test_common_task_membership(self):
        row = first_match(
            (row for row in self.original["cases"]
             if row["id"] != "abc389_g" and row["spec_solved"]),
            "common-nine result",
        )
        row["spec_solved"] = False
        self.reject(
            "Unexpected common-nine task membership",
            FIGURES.common_nine, self.original, self.out,
        )

    def test_source_line_axis_bounds(self):
        row = first_match(
            (row for row in self.original["cases"]
             if row["id"] != "abc389_g" and row["spec_solved"]),
            "common-nine result",
        )
        row["source"]["line_count"] = 151
        self.reject(
            "Source-line count exceeds chart axis",
            FIGURES.common_nine, self.original, self.out,
        )

    def test_common_source_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["common_first9_code_lines"]["sum"] += 1
        self.reject("Common-nine source summary mismatch",
                    FIGURES.common_nine, self.original, self.out)

    def test_paired_task_membership(self):
        self.reproduction["paired_evaluated_summary"]["ids"].pop()
        self.reject(
            "Unexpected paired-task membership",
            FIGURES.paired_cost, self.reproduction, self.out,
        )

    def test_paired_win_count(self):
        rows = {(row["id"], row["model"]): row for row in self.reproduction["case_records"]}
        gguf, qad = FIGURES.MODELS[:2]
        ids = self.reproduction["paired_evaluated_summary"]["ids"]
        task = first_match(
            (task for task in ids
             if rows[task, gguf]["metrics"]["elapsed_s"]
             < rows[task, qad]["metrics"]["elapsed_s"]),
            "paired request-time win",
        )
        rows[task, gguf]["metrics"]["elapsed_s"] = rows[task, qad]["metrics"]["elapsed_s"]
        self.reject(
            "Paired request-time win count mismatch",
            FIGURES.paired_cost, self.reproduction, self.out,
        )

    def test_paired_axis_bounds(self):
        task = self.reproduction["paired_evaluated_summary"]["ids"][0]
        row = first_match(
            (row for row in self.reproduction["case_records"]
             if row["id"] == task and row["model"] == FIGURES.MODELS[0]),
            "paired request metric",
        )
        row["metrics"]["completion_tokens"] = 100001
        self.reject(
            "Paired request metric outside chart axis",
            FIGURES.paired_cost, self.reproduction, self.out,
        )

    def test_published_reference_cardinality(self):
        self.reproduction["published_reference_scores"]["artificial_analysis"]["rows"].pop()
        self.reject(
            "Published reference row count mismatch",
            FIGURES.aa_context, self.reproduction, self.out,
        )

    def test_published_reference_axis_bounds(self):
        row = self.reproduction["published_reference_scores"]["artificial_analysis"]["rows"][0]
        row["terminal_bench_percent"] = -1
        self.reject(
            "Published reference percentage outside chart axis",
            FIGURES.aa_context, self.reproduction, self.out,
        )


if __name__ == "__main__":
    unittest.main()
