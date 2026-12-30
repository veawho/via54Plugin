"""Unit tests for via54lab_report CLI & template-preserving Excel writer."""
from __future__ import annotations

import importlib.util
import pathlib
import sys
import tempfile
import unittest

import pandas as pd

MAIN_PY = pathlib.Path(__file__).resolve().parent.parent / "src" / "main.py"
SPEC = importlib.util.spec_from_file_location("via54lab_report_main", str(MAIN_PY))
MOD = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MOD)


class TestVia54LabReport(unittest.TestCase):
    def test_verify_logic_passes_consistent_sales_data(self) -> None:
        df = pd.DataFrame([
            {"产品": "A", "厂家": "CorpX", "区域": "East", "销售额": 100},
            {"产品": "A", "厂家": "CorpX", "区域": "West", "销售额": 200},
            {"产品": "总计", "厂家": "CorpX", "区域": "All", "销售额": 300},
        ])
        res = MOD.verify_logic("dummy.xlsx", df)
        self.assertEqual(res["status"], "pass")
        self.assertEqual(res["errors"], [])

    def test_verify_logic_catches_sum_mismatch_and_vendor_conflict(self) -> None:
        df = pd.DataFrame([
            {"产品": "B", "厂家": "辉瑞", "区域": "East", "销售额": 100},
            {"产品": "B", "厂家": "Pfizer", "区域": "West", "销售额": 200},
            {"产品": "总计", "厂家": "辉瑞", "区域": "All", "销售额": 999},
        ])
        res = MOD.verify_logic("dummy.xlsx", df)
        self.assertEqual(res["status"], "fail")
        self.assertGreaterEqual(len(res["errors"]), 2)

    def test_fill_excel_preserving_template_preserves_formula_and_title(self) -> None:
        try:
            import openpyxl
        except ImportError:
            self.skipTest("openpyxl not installed in this venv")

        with tempfile.TemporaryDirectory() as tmp:
            tpl = pathlib.Path(tmp) / "tpl.xlsx"
            out = pathlib.Path(tmp) / "out.xlsx"
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "CustomSales"
            ws["A1"] = "产品"
            ws["B1"] = "销售额"
            ws["C1"] = "含税"
            ws["C2"] = "=B2*1.13"
            wb.save(tpl)

            df = pd.DataFrame([{"产品": "DrugX", "销售额": 100}])
            meta = MOD.fill_excel_preserving_template(df, str(tpl), str(out))
            self.assertEqual(meta["engine"], "openpyxl")
            self.assertTrue(meta["preserved_template"])

            wb_out = openpyxl.load_workbook(out)
            ws_out = wb_out.active
            self.assertEqual(ws_out.title, "CustomSales")
            self.assertEqual(ws_out["A2"].value, "DrugX")
            self.assertEqual(ws_out["B2"].value, 100)
            self.assertEqual(ws_out["C2"].value, "=B2*1.13")


if __name__ == "__main__":
    unittest.main()
