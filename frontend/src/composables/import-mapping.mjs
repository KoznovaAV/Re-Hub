export const emptyLayout = () => ({
  sheet: '', headerRow: 1, keyMode: 'anonymous', externalId: '',
  name: '', contact: '', joinedOn: '', tags: '', excluded: '', inactive: '', total: '', unsent: '', period: '', newPeriod: '',
});

export function mappedImportContext(kind, layout) {
  const snapshot = kind === 'slice';
  const column = value => String(value ?? '').trim().toUpperCase();
  const keyMode = layout.keyMode;
  const columns = snapshot
    ? { external_id: column(layout.externalId), total_docs: column(layout.total), unsent_docs: column(layout.unsent) }
    : { [keyMode === 'kcr' ? 'kcr_code' : 'anonymous_id']: column(layout.externalId), name: column(layout.name), contact_details: column(layout.contact),
        joined_on: column(layout.joinedOn), tags: column(layout.tags), excluded: column(layout.excluded), inactive: column(layout.inactive) };
  const sheet = layout.sheet.trim();
  const header = Number(layout.headerRow);
  if (!sheet || sheet.length > 31) throw new Error('Укажите точное название листа Excel.');
  if (!Number.isInteger(header) || header < 1 || header > 100) throw new Error('Строка заголовков должна быть от 1 до 100.');
  if (!['anonymous', 'kcr'].includes(keyMode)) throw new Error('Выберите тип идентификатора.');
  if (!layout.externalId.trim() || (snapshot && !layout.unsent.trim())) throw new Error('Укажите колонки ID и количества непереданных документов.');
  const period = layout.period === 'new' ? String(layout.newPeriod ?? '').trim().toUpperCase() : layout.period;
  if (snapshot && layout.period === 'new' && !/^(?:Y[1-9]\d{3}|[1-9]\d{3}Q[1-4])$/.test(period)) throw new Error('Укажите код нового периода: 2026Q4 или Y2027.');
  if (snapshot && !period) throw new Error('Выберите отчётный период.');
  for (const [field, value] of Object.entries(columns)) {
    if (!value) {
      delete columns[field];
      continue;
    }
    const position = [...value].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    if (!/^[A-Z]{1,2}$/.test(value) || position > 128) throw new Error('Укажите буквы колонок Excel от A до DX.');
  }
  if (new Set(Object.values(columns)).size !== Object.keys(columns).length) throw new Error('Используйте разные колонки для разных полей.');
  return JSON.stringify({
    mapping_profile: 'explicit_columns_v1', key_mode: keyMode,
    layout: { sheet, header_row: header, columns },
    ...(snapshot ? { period_scope: [period] } : {}),
  });
}
