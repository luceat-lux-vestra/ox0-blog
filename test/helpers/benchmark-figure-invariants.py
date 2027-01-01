"""Regression checks using the immutable public benchmark receipts."""
import copy
import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[2]
ARTICLE = "muse-glimmer-1-5-30b-livecodebench-pilot"
ASSETS = ROOT / "assets" / "articles" / ARTICLE
RECEIPTS = ROOT / "posts" / ARTICLE
SPEC = importlib.util.spec_from_file_location(
    "benchmark_figures", ASSETS / "generate-benchmark-figures.py"
)
FIGURES = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FIGURES)
ORIGINAL = FIGURES.read(RECEIPTS, "frontier-original10-comparison-receipt.json")
REPRODUCTION = FIGURES.read(RECEIPTS, "reproduction-receipt.json")


class BenchmarkFigureInvariants(unittest.TestCase):
    def setUp(self):
        self.original = copy.deepcopy(ORIGINAL)
        self.reproduction = copy.deepcopy(REPRODUCTION)
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.out = pathlib.Path(temporary.name)

    def reject(self, function, *inputs):
        with self.assertRaises(AssertionError):
            function(*inputs)

    def test_valid_figure_bytes(self):
        FIGURES.outcome_matrix(self.original, self.out)
        FIGURES.common_nine(self.original, self.out)
        FIGURES.paired_cost(self.reproduction, self.out)
        FIGURES.aa_context(self.reproduction, self.out)
        names = {
            "original-ten-outcomes.svg",
            "common-nine-source-lines.svg",
            "local-common23-request-cost.svg",
            "published-aa-context.svg",
        }
        self.assertEqual({path.name for path in self.out.iterdir()}, names)
        for name in names:
            self.assertEqual((self.out / name).read_bytes(), (ASSETS / name).read_bytes(), name)

    def test_fixed_data_cardinality(self):
        self.original["tasks"].pop()
        self.reject(FIGURES.fixed_data, self.original)

    def test_tolerance_only_identity(self):
        row = next(row for row in self.original["cases"]
                   if row["contest_tolerance_diagnostic"]
                   and row["contest_tolerance_diagnostic"]["result"] == "PASS"
                   and row["strict"]["result"] != "PASS")
        row["id"] = "wrong-id"
        self.reject(FIGURES.outcome, row)

    def test_no_fenced_code_identity(self):
        row = next(row for row in self.original["cases"]
                   if row["strict"]["result"] == "no_fenced_code")
        row["strict"]["tests_executed"] = 1
        self.reject(FIGURES.outcome, row)

    def test_strict_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["strict_passed"] += 1
        self.reject(FIGURES.outcome_matrix, self.original, self.out)

    def test_contest_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["spec_solved"] += 1
        self.reject(FIGURES.outcome_matrix, self.original, self.out)

    def test_outcome_layout_bounds(self):
        rows, ids, ordered = FIGURES.fixed_data(self.original)
        # Inject a larger display ordering after the earlier cardinality check;
        # directly exercise the independently defensive layout invariant.
        with patch.object(FIGURES, "fixed_data", return_value=(rows, ids, ordered + ordered[:4])):
            self.reject(FIGURES.outcome_matrix, self.original, self.out)

    def test_common_task_membership(self):
        row = next(row for row in self.original["cases"]
                   if row["id"] != "abc389_g" and row["spec_solved"])
        row["spec_solved"] = False
        self.reject(FIGURES.common_nine, self.original, self.out)

    def test_source_line_axis_bounds(self):
        row = next(row for row in self.original["cases"]
                   if row["id"] != "abc389_g" and row["spec_solved"])
        row["source"]["line_count"] = 151
        self.reject(FIGURES.common_nine, self.original, self.out)

    def test_common_source_summary_consistency(self):
        self.original["summary"][FIGURES.MODELS[0]]["common_first9_code_lines"]["sum"] += 1
        self.reject(FIGURES.common_nine, self.original, self.out)

    def test_paired_task_membership(self):
        self.reproduction["paired_evaluated_summary"]["ids"].pop()
        self.reject(FIGURES.paired_cost, self.reproduction, self.out)

    def test_paired_win_count(self):
        rows = {(row["id"], row["model"]): row for row in self.reproduction["case_records"]}
        gguf, qad = FIGURES.MODELS[:2]
        ids = self.reproduction["paired_evaluated_summary"]["ids"]
        task = next(task for task in ids
                    if rows[task, gguf]["metrics"]["elapsed_s"]
                    < rows[task, qad]["metrics"]["elapsed_s"])
        rows[task, gguf]["metrics"]["elapsed_s"] = rows[task, qad]["metrics"]["elapsed_s"]
        self.reject(FIGURES.paired_cost, self.reproduction, self.out)

    def test_paired_axis_bounds(self):
        task = self.reproduction["paired_evaluated_summary"]["ids"][0]
        row = next(row for row in self.reproduction["case_records"]
                   if row["id"] == task and row["model"] == FIGURES.MODELS[0])
        row["metrics"]["completion_tokens"] = 100001
        self.reject(FIGURES.paired_cost, self.reproduction, self.out)

    def test_published_reference_cardinality(self):
        self.reproduction["published_reference_scores"]["artificial_analysis"]["rows"].pop()
        self.reject(FIGURES.aa_context, self.reproduction, self.out)

    def test_published_reference_axis_bounds(self):
        row = self.reproduction["published_reference_scores"]["artificial_analysis"]["rows"][0]
        row["terminal_bench_percent"] = -1
        self.reject(FIGURES.aa_context, self.reproduction, self.out)


if __name__ == "__main__":
    unittest.main()
