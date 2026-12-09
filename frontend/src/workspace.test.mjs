import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from './mock/data.js';
import { periodSeries } from './composables/period-summary.js';

const period='2026Q3';
const makeClient=(id,history,owner=null) => ({id, externalId:id, name:id, history, owner,
  pool:true, active:true, events:[], stage:'В работе', tags:[]});
const row=(unsent, date='2026-10-20') => ({period,date,unsent,total:100,observed:true});
const clients=[makeClient('seen',[row(25)]),makeClient('older',[row(90,'2026-10-01')]),
  makeClient('empty',[]),makeClient('zero',[row(0)],'operator-b')];

test('period chart excludes missing slices and keeps observed zero', () => {
  store.periodDates={[period]:'2026-10-20'};
  const latest = periodSeries(clients).at(-1);
  assert.equal(latest.unsent,25);
  assert.equal(latest.clients,2);
});
