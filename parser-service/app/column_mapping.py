"""Явное сопоставление колонок для одного листа Excel."""

import re
from openpyxl.utils.cell import column_index_from_string

PROFILE = "explicit_columns_v1"
MAX_COLUMN = 128
MAX_HEADER_ROW = 100
MAX_SCANNED_CELLS = 1_000_000


def validate_layout(layout, allowed, required):
    if not isinstance(layout, dict) or set(layout) != {"sheet", "header_row", "columns"}:
        raise ValueError("Укажите лист, номер строки заголовков и колонки.")
    sheet, header, columns = layout["sheet"], layout["header_row"], layout["columns"]
    if not isinstance(sheet, str) or not sheet.strip() or len(sheet) > 31:
        raise ValueError("Укажите точное название листа Excel.")
    if type(header) is not int or not 1 <= header <= MAX_HEADER_ROW:
        raise ValueError(f"Строка заголовков должна быть от 1 до {MAX_HEADER_ROW}.")
    if not isinstance(columns, dict) or not required <= columns.keys() <= allowed:
        raise ValueError("Проверьте обязательные поля сопоставления колонок.")
    indices = {}
    for field, column in columns.items():
        if not isinstance(column, str) or not re.fullmatch(r"[A-Z]{1,2}", column):
            raise ValueError("Укажите колонку буквами Excel, например A или AA.")
        index = column_index_from_string(column)
        if index > MAX_COLUMN:
            raise ValueError("Выберите колонку от A до DX.")
        indices[field] = index - 1
    if len(set(indices.values())) != len(indices):
        raise ValueError("Одна колонка не может соответствовать двум полям.")
    return indices


def sheet_header_matches(sheet, header, indices):
    row = next(sheet.iter_rows(min_row=header, max_row=header, max_col=max(indices.values()) + 1), ())
    return bool(row and all(isinstance(row[i].value, str) and row[i].value.strip()
                            and row[i].data_type not in {"f", "e"} for i in indices.values()))
