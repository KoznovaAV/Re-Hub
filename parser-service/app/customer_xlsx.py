"""Адаптер для явно названных вкладок октябрьского среза КЦР.

Парсер — чистая функция: он читает ячейки, проверяет лексическую форму и
возвращает ParserResult v1. Он не пишет в БД, не разрешает дубли ключей
для импорта и не изменяет исходную книгу.

Пары-дубли намеренно остаются в ``rows`` (а также в ``key_hint`` отклонённых
строк). Решение на уровне файла о дублях по T-02 IM-01 принимает доменный
компонент на Go.
"""

import argparse
from collections import Counter, defaultdict
from datetime import date
import json
import math
from pathlib import Path
import re
from zipfile import BadZipFile
from xml.etree.ElementTree import ParseError

try:
    from .xlsx_limits import check_archive, WorkbookLimitError
    from . import column_mapping
except ImportError:
    from xlsx_limits import check_archive, WorkbookLimitError
    import column_mapping

from openpyxl import load_workbook
from openpyxl.utils.cell import get_column_letter
from openpyxl.utils.exceptions import InvalidFileException

# Titles retained for the historical fixture generator.
PERIODS = {
    "весь 2025 год": "Y2025",
    "1 кв 2026": "2026Q1",
    "2 кв 2026": "2026Q2",
    "3 кв 2026": "2026Q3",
}
PERIOD_CODE = re.compile(r"(?:Y[1-9][0-9]{3}|[1-9][0-9]{3}Q[1-4])")


def sheet_period(title):
    title = normalized(title)
    annual = re.fullmatch(r"(?:весь )?([1-9][0-9]{3})(?: год)?", title)
    if annual:
        return "Y" + annual[1]
    quarter = re.fullmatch(r"(i{1,3}|iv|[1-4]) кв\.? ([1-9][0-9]{3})", title)
    if quarter:
        number = {"i": "1", "ii": "2", "iii": "3", "iv": "4"}.get(quarter[1], quarter[1])
        return quarter[2] + "Q" + number
    return None


PROFILE = "customer_october_tabs_v1"
ANONYMOUS = re.compile(r"[A-Z]{3}[0-9]{5}")
NUMBER = re.compile(r"(?:[0-9]+|[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+)")
MAX_INTEGER = 2147483647
DEFAULT_MAX_SCANNED_ROWS = 100_000


def normalized(value):
    return " ".join(value.casefold().split()) if isinstance(value, str) else ""


def cell_raw_value(cell):
    """Вернуть только JSON-примитив, который может попасть в ошибку ParserResult."""
    raw = cell.value
    if type(raw) in (str, int, bool) or type(raw) is float and math.isfinite(raw):
        return raw
    return None


def key_from(cell, pattern):
    """Вернуть корректный текстовый ключ или None (для read-only диагностики)."""
    value = cell.value
    if cell.data_type in {"f", "e"} or not isinstance(value, str):
        return None
    value = value.strip()
    return value if pattern.fullmatch(value) else None


def key_error_from(cell, pattern):
    """Вернуть ``(external_id, error_code)`` для обязательной текстовой колонки ключа."""
    value = cell.value
    if cell.data_type == "f":
        return None, "FORMULA_NOT_ALLOWED"
    if cell.data_type == "e":
        return None, "INVALID_EXTERNAL_ID"
    if value is None or isinstance(value, str) and not value.strip():
        return None, "INVALID_EXTERNAL_ID"
    if not isinstance(value, str):
        # AC-13: числовой ключ Excel не восстанавливается догадкой о ведущих нулях.
        return None, "KEY_MUST_BE_TEXT"
    value = value.strip()
    if not pattern.fullmatch(value):
        return None, "INVALID_EXTERNAL_ID"
    return value, None


def number_from(cell, allow_missing, *, reject_percent=False):
    """Нормализовать целочисленную ячейку, не вычисляя формулы и ячейки ошибок."""
    value = cell.value
    if cell.data_type == "f":
        return None, "FORMULA_NOT_ALLOWED"
    if cell.data_type == "e":
        return None, "EXCEL_CELL_ERROR"
    if value is None or isinstance(value, str) and not value.strip():
        return None, None if allow_missing else "INTEGER_REQUIRED"
    if reject_percent and "%" in (getattr(cell, "number_format", "") or ""):
        return None, "PERCENT_NOT_COUNT"
    if type(value) in (int, float) and math.isfinite(value) and int(value) == value:
        number = int(value)
    elif isinstance(value, str) and NUMBER.fullmatch(value.strip()):
        try:
            number = int(re.sub(r"[ \u00a0\u202f]", "", value.strip()))
        except ValueError:
            return None, "INVALID_INTEGER"
    else:
        return None, "INVALID_INTEGER"
    return (number, None) if 0 <= number <= MAX_INTEGER else (None, "INTEGER_OUT_OF_RANGE")


def row_is_empty(cells):
    return all(cell.value is None or isinstance(cell.value, str) and not cell.value.strip()
               for cell in cells)


def validate_context(context):
    required = {"contract_version", "file_kind", "key_mode", "mapping_profile",
                "snapshot_date", "period_scope", "coverage"}
    if (not isinstance(context, dict) or not required <= context.keys()
            or context.keys() - required - {"supersedes_snapshot_id", "layout"}):
        raise ValueError("Invalid snapshot context fields")
    custom = context["mapping_profile"] == column_mapping.PROFILE
    if ((context["contract_version"], context["file_kind"]) != ("1.0", "snapshot")
            or context["mapping_profile"] not in (PROFILE, column_mapping.PROFILE)
            or ("layout" in context) != custom):
        raise ValueError("Unsupported contract, file kind or mapping profile")
    modes = ("anonymous", "kcr") if custom else ("anonymous",)
    if context["key_mode"] not in modes or context["coverage"] not in ("unknown", "full_declared"):
        raise ValueError("Invalid key mode or coverage")
    scope = context["period_scope"]
    if (not isinstance(scope, list)
            or any(not isinstance(code, str) or not re.fullmatch(r"[A-Z0-9_]{1,40}", code) for code in scope)
            or len(set(scope)) != len(scope)
            or (len(scope) != 1 if custom else any(not PERIOD_CODE.fullmatch(code) for code in scope))):
        raise ValueError("Invalid period scope for the selected profile")
    day = context["snapshot_date"]
    if not isinstance(day, str):
        raise ValueError("snapshot_date must be YYYY-MM-DD")
    try:
        is_iso_day = date.fromisoformat(day).isoformat() == day
    except ValueError:
        is_iso_day = False
    if not is_iso_day:
        raise ValueError("snapshot_date must be YYYY-MM-DD")


def parse_file(file_path, context, max_rows=None):
    """Вернуть ParserResult v1. Проверка дублей и запись — за вызывающей стороной.

    ``max_rows`` — необязательный транспортный предохранитель. При превышении
    результат сохраняет уже разобранные строки и добавляет file-ошибку
    ``ROW_LIMIT_EXCEEDED``, чтобы HTTP-слой вернул понятную ошибку и не выдавал
    книгу за полностью разобранную.
    """
    validate_context(context)
    mode = context["key_mode"]
    layout = context.get("layout")
    fields = {"external_id", "total_docs", "unsent_docs"}
    mapping = column_mapping.validate_layout(layout, fields, {"external_id", "unsent_docs"}) if "layout" in context else None
    result = {"contract_version": "1.0", "file_kind": "snapshot", "key_mode": mode,
              "nonempty_row_count": 0, "rows": [], "errors": []}

    def file_error(code, message, source=None):
        result["errors"].append({"scope": "file", "code": code, "message": message,
                                 "source": source, "raw_value": None})
        return result

    try:
        check_archive(file_path)
        book = load_workbook(file_path, read_only=True, data_only=False, keep_links=False)
    except WorkbookLimitError:
        return file_error("XLSX_LIMIT_EXCEEDED", "Workbook archive exceeds parsing limits")
    except (OSError, BadZipFile, InvalidFileException, ValueError, KeyError, ParseError,
            RuntimeError):
        return file_error("INVALID_XLSX", "The XLSX package could not be opened")
    try:
        if mapping:
            if layout["sheet"] not in book.sheetnames:
                return file_error("UNEXPECTED_SHEETS", f"Лист «{layout['sheet']}» не найден.")
            sheet = book[layout["sheet"]]
            header_row = layout["header_row"]
            if not column_mapping.sheet_header_matches(sheet, header_row, mapping):
                return file_error("INVALID_HEADER", "Проверьте строку заголовков и выбранные колонки.",
                                  {"sheet": sheet.title, "row": header_row, "column": None})
            sheets = [(sheet, context["period_scope"][0])]
            key_column, total_column, unsent_column = mapping["external_id"], mapping.get("total_docs"), mapping["unsent_docs"]
            max_col = max(mapping.values()) + 1
        else:
            if book.sheetnames == ["1-3 кв 25"]:
                return file_error("LEGACY_DEBT_WORKBOOK", "Лист «1-3 кв 25» содержит исторические статусы и проценты долга. Используйте последнюю выгрузку КЦР и срез от 20 октября.")
            actual = [sheet_period(sheet) for sheet in book.sheetnames]
            scope = context["period_scope"]
            if None in actual or len(set(actual)) != len(actual) or (scope and set(actual) != set(scope)):
                return file_error("PERIOD_SCOPE_MISMATCH", "Tabs must match the explicit period scope")
            expected_headers = {
                1: "уникальны обезличинный идентификатор",
                4: "документов всего",
                5: "всего не отправлено документов",
            }
            for sheet in book:
                header = next(sheet.iter_rows(min_row=2, max_row=2, max_col=5), ())
                column_headers = {**expected_headers,
                                  2: "код кцр" if sheet_period(sheet.title).startswith("Y") else "код сц"}
                for column, expected in column_headers.items():
                    if len(header) < column or normalized(header[column - 1].value) != expected:
                        source = {"sheet": sheet.title, "row": 2, "column": "ABCDE"[column - 1]}
                        return file_error("INVALID_HEADER", "Unexpected snapshot header", source)
            sheets = [(sheet, sheet_period(sheet.title)) for sheet in book]
            header_row, max_col = 2, 5
            key_column, total_column, unsent_column = 0, 3, 4
        key_pattern = ANONYMOUS if mode == "anonymous" else re.compile(r"[0-9]{7}")
        # max_rows ограничивает непустые строки. Физическое сканирование
        # дополнительно защищено лимитом не меньше DEFAULT_MAX_SCANNED_ROWS,
        # чтобы не перебирать миллион пустых строк в повреждённой книге.
        max_scanned_rows = max(max_rows or 0, DEFAULT_MAX_SCANNED_ROWS)
        if mapping:
            max_scanned_rows = min(max_scanned_rows, column_mapping.MAX_SCANNED_CELLS // max_col)
        scanned_rows = 0
        for sheet, period in sheets:
            for index, cells in enumerate(sheet.iter_rows(min_row=header_row + 1, max_col=max_col), header_row + 1):
                scanned_rows += 1
                if scanned_rows > max_scanned_rows:
                    return file_error(
                        "ROW_LIMIT_EXCEEDED",
                        f"Snapshot scan exceeds {max_scanned_rows} rows",
                    )
                if row_is_empty([cells[i] for i in mapping.values()] if mapping else cells):
                    continue
                result["nonempty_row_count"] += 1
                if max_rows is not None and result["nonempty_row_count"] > max_rows:
                    return file_error(
                        "ROW_LIMIT_EXCEEDED",
                        f"Snapshot contains more than {max_rows} non-empty rows",
                    )
                source = {"sheet": sheet.title, "row": index}
                external_id, key_error = key_error_from(cells[key_column], key_pattern)
                total, total_error = (number_from(cells[total_column], allow_missing=True, reject_percent=bool(mapping))
                                      if total_column is not None else (None, None))
                unsent, unsent_error = number_from(cells[unsent_column], allow_missing=False, reject_percent=bool(mapping))
                failures = [
                    (key_column, key_error),
                    (total_column, total_error),
                    (unsent_column, unsent_error),
                ]
                for column, code in failures:
                    if code:
                        result["errors"].append({
                            "scope": "row", "code": code,
                            "message": f"Invalid field at column {get_column_letter(column + 1)}",
                            "source": {**source, "column": get_column_letter(column + 1)},
                            "raw_value": cell_raw_value(cells[column]),
                            "key_hint": {"external_id": external_id, "period_code": period},
                        })
                if not any(code for _, code in failures):
                    result["rows"].append({"source": source, "data": {
                        "external_id": external_id, "period_code": period,
                        "total_docs": total, "unsent_docs": unsent}})
        if result["nonempty_row_count"] == 0:
            return file_error("NO_DATA_ROWS", "The snapshot contains no non-empty data rows")
        return result
    except (ParseError, BadZipFile, KeyError, ValueError, RuntimeError):
        result["rows"] = []
        return file_error("INVALID_XLSX", "The XLSX package is malformed")
    finally:
        book.close()


def find_duplicates(result):
    """Вернуть группы дублей ``(external_id, period_code)`` для диагностики.

    Учитываются и принятые строки, и отклонённые строки с читаемым ``key_hint``,
    как требует T-02 IM-01. Функция намеренно не входит в ParserResult v1:
    отклонение всего файла остаётся решением доменного слоя.
    """
    observations = defaultdict(list)
    for row in result["rows"]:
        data = row["data"]
        observations[(data["external_id"], data["period_code"])].append(
            {"source": row["source"], "kind": "row"})
    for error in result["errors"]:
        if error["scope"] != "row":
            continue
        hint = error.get("key_hint") or {}
        if hint.get("external_id") and hint.get("period_code"):
            observations[(hint["external_id"], hint["period_code"])].append(
                {"source": error["source"], "kind": "error"})
    groups = []
    for (external_id, period_code), items in observations.items():
        if len(items) > 1:
            items.sort(key=lambda item: (item["source"]["sheet"], item["source"]["row"]))
            groups.append({"external_id": external_id, "period_code": period_code,
                           "observations": items})
    groups.sort(key=lambda group: (group["period_code"], group["external_id"]))
    return groups


def summary(result):
    parsed_duplicates = Counter((row["data"]["external_id"], row["data"]["period_code"])
                                for row in result["rows"])
    rejected = {(e["source"]["sheet"], e["source"]["row"])
                for e in result["errors"] if e["scope"] == "row"}
    duplicate_groups = find_duplicates(result)
    return {
        "source_rows": result["nonempty_row_count"],
        "parsed_rows": len(result["rows"]),
        "rejected_rows": len(rejected),
        "duplicates_in_parsed_rows": sum(count - 1 for count in parsed_duplicates.values()),
        "duplicate_groups": len(duplicate_groups),
        "duplicate_observations": sum(len(group["observations"]) - 1
                                      for group in duplicate_groups),
        "errors_by_code": dict(Counter(error["code"] for error in result["errors"])),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook", type=Path)
    parser.add_argument("context", type=Path)
    parser.add_argument("--summary", action="store_true", help="Print aggregate counts only")
    args = parser.parse_args()
    data = parse_file(args.workbook, json.loads(args.context.read_text(encoding="utf-8")))
    print(json.dumps(summary(data) if args.summary else data, ensure_ascii=False, indent=2))
    raise SystemExit(any(error["scope"] == "file" for error in data["errors"]))
