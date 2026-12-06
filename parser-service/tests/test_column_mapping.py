import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook

from app import customer_clients, customer_xlsx
from app.contract import validate_result


class ColumnMappingTest(unittest.TestCase):
    def make_workbook(self, name, cells, formats=None):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name) / "custom.xlsx"
        book = Workbook()
        book.active.title = name
        book.create_sheet("Служебное")
        for position, value in cells.items():
            book[name][position] = value
        for position, number_format in (formats or {}).items():
            book[name][position].number_format = number_format
        book.save(path)
        return path

    def test_directory_can_map_code_without_rewriting_workbook(self):
        path = self.make_workbook("Клиенты поставщика", {"D1": "Код", "F1": "Компания", "D2": "0012345", "F2": "Пример"})
        context = {"file_kind": "clients", "contract_version": "1.0", "key_mode": "kcr",
                   "mapping_profile": "explicit_columns_v1",
                   "layout": {"sheet": "Клиенты поставщика", "header_row": 1,
                              "columns": {"kcr_code": "D", "name": "F"}}}
        result = validate_result(customer_clients.parse_file(path, context))
        self.assertEqual(result["rows"], [{"source": {"sheet": "Клиенты поставщика", "row": 2},
                                          "data": {"external_id": "0012345", "name": "Пример"}}])

    def test_snapshot_uses_chosen_period_and_reports_actual_column(self):
        path = self.make_workbook("Отчёт", {"C4": "ID", "AA4": "Остаток", "C5": "ABC00001", "AA5": 3,
                                           "C6": "ABC00002", "AA6": "=1+2", "B7": "примечание",
                                           "C8": "ABC00003", "AA8": 1}, {"AA8": "0%"})
        context = {"file_kind": "snapshot", "contract_version": "1.0", "key_mode": "anonymous", "coverage": "unknown",
                   "mapping_profile": "explicit_columns_v1", "snapshot_date": "2026-10-20", "period_scope": ["2026Q3"],
                   "layout": {"sheet": "Отчёт", "header_row": 4,
                              "columns": {"external_id": "C", "unsent_docs": "AA"}}}
        result = validate_result(customer_xlsx.parse_file(path, context))
        self.assertEqual(result["nonempty_row_count"], 3)
        self.assertEqual(result["rows"][0]["data"], {"external_id": "ABC00001", "period_code": "2026Q3",
                                                     "total_docs": None, "unsent_docs": 3})
        self.assertEqual(result["errors"][0]["source"], {"sheet": "Отчёт", "row": 6, "column": "AA"})
        self.assertEqual(result["errors"][1]["code"], "PERCENT_NOT_COUNT")
        context["layout"]["columns"]["unsent_docs"] = "C"
        with self.assertRaises(ValueError):
            customer_xlsx.parse_file(path, context)
