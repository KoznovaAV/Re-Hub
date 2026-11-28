import importlib.util
from pathlib import Path
import unittest

MODULE_PATH = Path(__file__).resolve().parents[1] / "qa" / "run_qa.py"
spec = importlib.util.spec_from_file_location("run_qa", MODULE_PATH)
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)


class QaCsvTest(unittest.TestCase):
    def test_formula_injection_is_neutralized(self):
        text = qa.error_csv([
            {"scope": "row", "row": 4, "code": "INVALID_INTEGER",
             "message": "=1+1", "raw_value": "=cmd"},
        ])
        self.assertIn('"\'=1+1"', text)
        self.assertIn('"\'=cmd"', text)

    def test_incomplete_rows_are_omitted(self):
        text = qa.error_csv([
            {"scope": "row", "code": "INVALID_INTEGER", "message": "missing row"},
            {"scope": "row", "row": 5, "code": "", "message": "missing code"},
            {"scope": "file", "code": "INVALID_XLSX", "message": "bad file"},
        ])
        self.assertIn("INVALID_XLSX", text)
        self.assertNotIn("missing row", text)
        self.assertNotIn("missing code", text)
