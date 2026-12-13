import test from 'node:test';
import assert from 'node:assert/strict';
import { clientMetrics, defaultReportPeriod, matchesArchiveGroup, store } from './mock/data.js';
import { periodSeries, snapshotSeries } from './composables/period-summary.js';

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

test('default period uses the last configured period with an actual slice', () => {
  const options = ['2026Q1', '2026Q2', '2026Q3'].map(code => ({ code }));
  assert.equal(defaultReportPeriod(options, { '2026Q2': '2026-10-20' }), '2026Q2');
  assert.equal(defaultReportPeriod(options, {}), '2026Q3');
});

test('archived document groups exclude missed observations and respect the selected quarter', () => {
  const earlier = '2026Q2';
  const date = '2026-10-20';
  store.periodDates = { [period]: date, [earlier]: date };

  const client = {
    ...makeClient('different-quarters', [row(40), { ...row(0), period: earlier }]),
    events: [{ type: 'call', period, result: 'Обещание', date: '2026-10-25', promise: '2026-12-20' }],
  };
  const oldMetrics = clientMetrics(client, earlier);
  assert.equal(oldMetrics.calls.count, 0);
  assert.equal(oldMetrics.calls.promise, null);
  assert.equal(matchesArchiveGroup(oldMetrics, 'received'), true);
  assert.equal(matchesArchiveGroup(clientMetrics(client, period), 'received'), false);
  assert.equal(matchesArchiveGroup(clientMetrics(client, period), 'waiting'), true);
  assert.equal(matchesArchiveGroup(clientMetrics(client, '2026Q1'), 'received'), false);
  assert.equal(matchesArchiveGroup(clientMetrics(clients[1], period), 'waiting'), false);
});

test('slice comparisons use dates within a quarter and matched clients only', () => {
  const earlier = '2026Q2';
  const sept = '2026-09-29';
  const oct = '2026-10-20';
  const records = [
    makeClient('both', [row(30, sept), row(20, oct), { ...row(90, oct), period: earlier }]),
    makeClient('absent-in-october', [row(60, sept)]),
    makeClient('new-in-october', [row(100, oct)]),
  ];
  const before = snapshotSeries(records, earlier);
  const current = snapshotSeries(records, period);
  assert.equal(before[0].delta, null);
  assert.deepEqual(current.map(value => [value.date, value.unsent]), [[sept, 90], [oct, 120]]);
  assert.deepEqual(
    [current[1].before, current[1].after, current[1].delta, current[1].comparable],
    [30, 20, -10, 1],
  );
});
