import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, classify, suggestions } from './composables/assistant.js';
import { store } from './mock/data.js';
import { periodSeries } from './composables/period-summary.js';

const period='2026Q3';
const makeClient=(id,history,owner=null) => ({id, externalId:id, name:id, history, owner,
  pool:true, active:true, events:[], stage:'В работе', tags:[]});
const row=(unsent, date='2026-10-20') => ({period,date,unsent,total:100,observed:true});
const clients=[makeClient('seen',[row(25)]),makeClient('older',[row(90,'2026-10-01')]),
  makeClient('empty',[]),makeClient('zero',[row(0)],'operator-b')];

test('assistant suggestions map to an available topic and reject unrelated questions', () => {
  for(const actor of ['admin','operator-a']) {
    for(const text of suggestions(actor)) assert.ok(classify(text,actor));
    assert.equal(classify('Какая погода в Москве?',actor),null);
  }
  assert.notEqual(classify('Сколько кандидатов на обзвон','operator-a'),'candidates');
});

test('assistant and chart distinguish missing slices from observed zero', () => {
  store.periodDates={[period]:'2026-10-20'};
  assert.equal(periodSeries(clients).at(-1).unsent,25);
  assert.deepEqual(answer('Кто без среза',clients,'admin',period,'2026-10-20').clients.map(c=>c.id),['older','empty']);
  const result=answer('Мои клиенты',clients,'operator-b',period,'2026-10-20');
  assert.deepEqual(result.clients.map(c=>c.id),['zero']);
  assert.equal(answer('Сколько документов не передано',[],'operator-a',period,'2026-10-20').clients.length,0);
});
