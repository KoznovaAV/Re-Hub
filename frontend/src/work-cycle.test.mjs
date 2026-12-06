import assert from 'node:assert/strict';
import test from 'node:test';
import { nextWorkAction, workCycle } from './composables/work-cycle.mjs';

const period = '2026Q3';
const today = '2026-12-06';
const completed = { type:'system', period, result:'cycle_completed', sliceDate:'2026-11-25', createdAt:'2026-11-26T10:00:00Z' };

test('completion belongs to a period and renewed debt keeps the cycle open through later slices', () => {
  const client = { events:[completed], history:[{ period, date:'2026-11-25', unsent:0 }] };
  assert.equal(workCycle(client, period).completed, true);
  assert.equal(workCycle(client, '2026Q2').completed, false);
  client.history.push({ period, date:'2026-11-27', unsent:5 }, { period, date:'2026-11-29', unsent:0 });
  assert.equal(workCycle(client, period).completed, false);
  assert.equal(workCycle(client, period).newDebt, '2026-11-27');
});

test('the work queue excludes prior periods and only proposes completion with an observed zero', () => {
  const callback = { type:'call', date:'2026-11-29', period, createdAt:'2026-11-29T10:00:00Z', callbackOn:'2026-12-03' };
  const promise = { type:'call', date:'2026-11-28', period, createdAt:'2026-11-28T10:00:00Z', promise:'2026-12-02' };
  const client = { owner:'operator-a', events:[{ ...callback, period:'2026Q2', callbackOn:'2026-12-01' }, callback, promise], history:[] };
  const cycle = workCycle(client, period);
  assert.deepEqual(nextWorkAction(client, period, { missing:true, unsent:0 }, cycle, today),
    { label:'Проверить передачу документов', date:'2026-12-02' });
  assert.deepEqual(nextWorkAction(client, period, { missing:false, unsent:0, last:{ date:'2026-12-04' } }, cycle, today),
    { label:'Завершить обзвон', date:'2026-12-04' });
  assert.equal(nextWorkAction(client, period, { missing:false, unsent:1 }, cycle, '2026-12-01'), null);
});
