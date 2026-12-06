import {csvCell} from "./call-list.mjs";

export const ERROR_CSV_HEADER = [
  "Лист", "Строка", "Колонка", "ID", "Период", "Код", "Причина", "Значение",
];

export function completeForCsv(error) {
  return Boolean(error.code && error.message && (error.scope !== "row" || error.row != null));
}

export function buildErrorsCsv(errors) {
  const rows = [
    ERROR_CSV_HEADER,
    ...errors.filter(completeForCsv).map((error) => [
      error.sheet,
      error.row,
      error.column,
      error.external_id,
      error.period_code,
      error.code,
      error.message,
      error.value ?? error.raw_value,
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(";")).join("\r\n");
}

const importHelp = new Map([
  ["FORMULA_NOT_ALLOWED", "Замените формулу проверенным значением."],
  ["FORMULA_OR_ERROR_NOT_ALLOWED", "В ячейке формула или ошибка Excel. Укажите проверенное исходное значение."],
  ["EXCEL_CELL_ERROR", "Исправьте ошибку Excel и сохраните корректное значение."],
  ["INVALID_EXTERNAL_ID", "Сверьте идентификатор клиента со справочником и введите его как текст."],
  ["INVALID_KCR_CODE", "Сверьте код КЦР со справочником."],
  ["KEY_MUST_BE_TEXT", "Идентификатор должен быть текстом. Проверьте ведущие нули по исходному справочнику."],
  ["MISSING_KEY", "Укажите идентификатор клиента и период."],
  ["CLIENT_UNKNOWN", "Проверьте код или сначала загрузите клиента в справочник."],
  ["DUPLICATE_KEY", "Найдите повторяющиеся записи и оставьте одну проверенную строку для каждого ключа."],
  ["PERIOD_OUT_OF_SCOPE", "Проверьте, что период строки входит в периоды загружаемого среза."],
  ["PERIOD_UNKNOWN", "Проверьте обозначение отчётного периода."],
  ["TOTAL_MISSING_FIRST_OBSERVATION", "Укажите число документов в поле «Всего». Прежнего значения за этот период пока нет."],
  ["UNSENT_GT_TOTAL", "Непереданных документов больше, чем всего. Сверьте оба числа с исходными данными."],
  ["INTEGER_OUT_OF_RANGE", "Число документов выходит за допустимые пределы. Проверьте значение."],
  ["INTEGER_REQUIRED", "Укажите целое число документов."],
  ["PERCENT_NOT_COUNT", "В колонке указан процент. Для среза нужны исходные количества документов."],
  ["INVALID_INTEGER", "Укажите целое неотрицательное число документов."],
  ["INVALID_BOOLEAN", "Проверьте значение признака по формату справочника."],
  ["INVALID_TAGS", "Проверьте список признаков клиента."],
  ["UNKNOWN_TAG", "Укажите признак из согласованного списка."],
  ["DUPLICATE_TAG", "Уберите повторяющийся признак клиента."],
  ["CONFLICTING_KEY_COLUMNS", "Сверьте идентификаторы в обеих колонках справочника."],
  ["TEXT_REQUIRED", "Введите значение как текст."],
]);

export function importErrorHelp(error) {
  return importHelp.get(error.code) ?? (error.scope === "file"
    ? "Проверьте формат исходного файла."
    : "Проверьте выделенную ячейку в исходном Excel.");
}

export function importErrorCell(error) {
  if (error.row == null) return "—";
  return error.column ? error.column + error.row : "Строка " + error.row;
}

export function missingClients(errors) {
  const clients = new Map();
  for (const error of errors) {
    if (error.code !== 'CLIENT_UNKNOWN' || !error.external_id) continue;
    const client = clients.get(error.external_id) ?? { id: error.external_id, periods: new Set(), rows: new Set() };
    if (error.period_code) client.periods.add(error.period_code);
    if (error.sheet && error.row != null) client.rows.add(error.sheet + '!' + importErrorCell(error));
    clients.set(client.id, client);
  }
  return [...clients.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function buildMissingClientsCsv(clients) {
  const rows = [
    ['ID клиента', 'Периоды', 'Листы и строки', 'Ответ поставщика'],
    ...clients.map(client => [client.id, [...client.periods].sort().join(', '), [...client.rows].join(', '), '']),
  ];
  return rows.map(row => row.map(csvCell).join(';')).join('\r\n');
}
