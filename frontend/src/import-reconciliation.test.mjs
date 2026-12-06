import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMissingClientsCsv, missingClients } from './composables/import-errors.mjs';
import { emptyLayout, mappedImportContext } from './composables/import-mapping.mjs';

test('discrepancies are grouped by verified ID and retain period and cell locations', () => {
  const error = { code:'CLIENT_UNKNOWN', external_id:'ABC00001', period_code:'2026Q3', sheet:'Отчёт', column:'D', row:5 };
  const clients = missingClients([error, { ...error, period_code:'2026Q2', row:7 }, { ...error, code:'DUPLICATE_KEY' }]);
  assert.equal(clients.length, 1);
  assert.match(buildMissingClientsCsv(clients), /"ABC00001";"2026Q2, 2026Q3";"Отчёт!D5, Отчёт!D7";""/);
});

test('one sheet is bound to the selected period and a column cannot be reused', () => {
  const layout = { ...emptyLayout(), sheet:'Отчёт', headerRow:'4', externalId:'b', total:'Z', unsent:'aa', period:'2026Q3' };
  const context = JSON.parse(mappedImportContext('slice', layout));
  assert.deepEqual(context.layout, { sheet:'Отчёт', header_row:4, columns:{external_id:'B', total_docs:'Z', unsent_docs:'AA'} });
  assert.deepEqual(context.period_scope, ['2026Q3']);
  assert.throws(() => mappedImportContext('slice', { ...layout, total:'aa' }), /разные колонки/);
});
