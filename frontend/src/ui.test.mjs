import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost'});
for(const name of ['window','document','Element','Document','HTMLElement','SVGElement','Node','localStorage','MutationObserver'])globalThis[name]=dom.window[name];
window.scrollTo=()=>{};
const {createApp,nextTick}=await import('vue');
const App=(await import('./App.js')).default;
const {store}=await import('./mock/data.js');
const errors=[];const app=createApp(App);app.config.errorHandler=e=>errors.push(e.stack);app.mount('#app');
const tick=()=>nextTick();
const buttons=text=>[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()===text);
const click=async text=>{assert.ok(buttons(text).length,`Missing ${text}`);buttons(text)[0].click();await tick();};
const settle=async predicate=>{const deadline=Date.now()+4000;while(!predicate()){if(Date.now()>deadline)throw new Error('UI did not settle');await new Promise(r=>setTimeout(r,10));await tick();}};
await tick();assert.ok(document.body.textContent.includes('Подготовить обзвон'));
await click('Настроить список обзвона');assert.ok(document.body.textContent.includes('Не передано документов от'));
assert.ok(document.body.textContent.includes('Срез:'));
assert.ok(document.querySelector('thead').textContent.includes('Тип клиента'));
assert.ok(!document.querySelector('thead').textContent.includes('Статус'));
assert.ok([...document.querySelectorAll('option')].some(o=>o.value==='vip'&&o.textContent==='ВИП'));
const originalClients = store.clients;
store.reportPeriod = '2026Q3';
const sampleClient = originalClients[0];
store.clients = [
  { ...sampleClient, id: 'no-history', externalId: 'TEST-NO-HISTORY', history: [] },
  { ...sampleClient, id: 'old-history', externalId: 'TEST-OLD-HISTORY', history: [
    { period: '2026Q2', date: '2026-07-20', total: 40, unsent: 7, observed: true },
  ] },
  { ...sampleClient, id: 'complete-current', externalId: 'TEST-COMPLETE', history: [
    { period: '2026Q3', date: '2026-12-01', total: 40, unsent: 0, observed: true },
  ] },
];
await tick();
const clientRow = code => [...document.querySelectorAll('tbody tr')].find(row => row.textContent.includes(code));
for (const code of ['TEST-NO-HISTORY', 'TEST-OLD-HISTORY']) {
  const row = clientRow(code);
  assert.deepEqual([...row.cells].slice(3, 6).map(cell => cell.textContent.trim()), ['—', '—', '—']);
  assert.ok(row.textContent.includes('Нет наблюдения'));
  assert.equal(row.querySelector('.meter'), null);
}
assert.ok(clientRow('TEST-COMPLETE').textContent.includes('не передано 0'));
assert.ok(clientRow('TEST-COMPLETE').textContent.includes('100%'));
store.clients = originalClients;
store.reportPeriod='2026Q2';await tick();
const amount=document.querySelector('input[type="number"]');amount.value='20';amount.dispatchEvent(new window.Event('input',{bubbles:true}));await tick();
assert.ok(document.querySelectorAll('tbody tr').length>0);
await click('Сбросить фильтры');await click('Открыть');assert.ok(document.body.textContent.includes('Связаться с клиентом'));
assert.equal(buttons('Переназначить').length,0);
assert.equal(buttons('Зафиксировать взаимодействие').length,0);
const actor=document.querySelector('select[aria-label="Текущий пользователь"]');
actor.value='operator-a';actor.dispatchEvent(new window.Event('change',{bubbles:true}));await tick();
const mine=store.clients.filter(c=>c.owner==='operator-a');
assert.equal(document.querySelectorAll('tbody tr').length,mine.length);
await click('Открыть');
assert.ok(document.body.textContent.includes('Последний звонок'));
await click('Зафиксировать взаимодействие');
const result=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='Перенос'));
result.value='Перенос';result.dispatchEvent(new window.Event('change',{bubbles:true}));await tick();
assert.ok(document.body.textContent.includes('Дата повторного звонка'));
const callback=document.querySelector('input[type="date"]');callback.value='2026-12-01';callback.dispatchEvent(new window.Event('input',{bubbles:true}));await tick();
await click('Сохранить');await settle(()=>store.clients.some(c=>c.events.some(e=>e.callbackOn==='2026-12-01')));
await click('← Назад');
await click('В работе');assert.ok(document.querySelectorAll('tbody tr').length>=mine.length);
const api=await import('./mock/api.js');
const contacted=store.clients.find(c=>c.events.some(e=>e.callbackOn==='2026-12-01'));
const oldStage=contacted.stage,oldActive=contacted.active,oldPromise=contacted.promise;
assert.equal((await api.addEvent(contacted.id,{type:'call',result:'Отказ'},'operator-a')).ok,true);
assert.equal(contacted.stage,oldStage);assert.equal(contacted.active,oldActive);assert.equal(contacted.promise,oldPromise);
assert.equal((await api.takeOverClient(contacted.id,'admin')).ok,false);
assert.equal((await api.addEvent(contacted.id,{type:'comment',comment:'admin write'},'admin')).ok,false);
assert.equal((await api.takeOverClient(contacted.id,'operator-b')).ok,true);
assert.equal(contacted.owner,'operator-b');
assert.equal((await api.addEvent(contacted.id,{type:'comment',comment:'stale write'},'operator-a')).ok,false);
assert.equal((await api.addEvent(contacted.id,{type:'comment',result:'Отказ'},'operator-b')).ok,false);
assert.equal((await api.addEvent(contacted.id,{type:'comment',comment:'Принято в работу'},'operator-b')).ok,true);
actor.value='admin';actor.dispatchEvent(new window.Event('change',{bubbles:true}));await tick();await click('Открыть импорт');
const duplicate=[...document.querySelectorAll('.demo-item')].find(b=>b.textContent.includes('Дубль кода'));duplicate.click();await settle(()=>buttons('Подтвердить импорт').length>0);
assert.equal(buttons('Подтвердить импорт')[0].disabled,true);
const consent=document.querySelector('input[type="checkbox"]');consent.checked=true;consent.dispatchEvent(new window.Event('change',{bubbles:true}));await tick();assert.equal(buttons('Подтвердить импорт')[0].disabled,false);
await click('Подтвердить импорт');await settle(()=>document.body.textContent.includes('Импорт завершён'));
assert.ok(store.clients.some(c=>c.externalId==='1045001'));assert.equal(store.clients.some(c=>c.externalId==='1045009'),false);
app.unmount();dom.window.close();assert.deepEqual(errors,[]);console.log('Admin filters, callback, operator queues and partial import OK');
