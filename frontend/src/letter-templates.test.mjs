import assert from 'node:assert/strict';
import test from 'node:test';
import { draftLetter, letterTemplates } from './composables/letter-templates.mjs';

const details = {
  client: { name:'Тестовая компания', externalId:'TEST001', events:[
    { type:'call', period:'2026Q2', promise:'2026-07-12' },
    { type:'call', period:'2026Q3', promise:'2026-11-20' },
  ] },
  author:'Оператор А', contact:'Анна', period:'2026Q3', periodLabel:'III кв. 2026', formatDate: date => date,
};

test('all letter drafts include the selected client, period and sender', () => {
  for (const { value } of letterTemplates) {
    const { subject, body } = draftLetter(value, details);
    assert.match(subject, /Тестовая компания \(КЦР TEST001\)/);
    assert.match(body, /III кв\. 2026/);
    assert.match(body, /Добрый день, Анна!/);
    assert.match(body, /Оператор А$/);
  }
});

test('a follow-up letter uses only a promise from the selected period', () => {
  const { body } = draftLetter('followup', details);
  assert.match(body, /2026-11-20/);
  assert.doesNotMatch(body, /2026-07-12/);
  const withoutPromise = draftLetter('followup', { ...details, period:'2026Q4', contact:'' });
  assert.match(withoutPromise.body, /подтвердите срок/);
  assert.match(withoutPromise.body, /^Добрый день!/);
});
