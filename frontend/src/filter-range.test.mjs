import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ref} from 'vue';
import {useClientFilters} from './composables/useClientFilters.js';
import {store,formatPeriodCode} from './mock/data.js';
test('document range is inclusive, zero is a bound, missing observations are excluded and reset clears the upper bound',()=>{
 store.reportPeriod='2026Q3';store.periodDates={};
 const clients=ref([0,8,20,21].map(n=>({id:String(n),externalId:String(n),name:String(n),events:[],tags:[],stage:'Не в работе',history:[{period:'2026Q3',date:'2026-10-20',total:100,unsent:n}]})));
 clients.value.push({id:'missing',externalId:'missing',name:'Missing',events:[],tags:[],history:[]});
 const f=useClientFilters(clients,ref('all'));
 f.minUnsent.value=8;f.maxUnsent.value=20;
 assert.deepEqual(f.filtered.value.map(r=>r.metrics.unsent).sort((a,b)=>a-b),[8,20]);
 f.minUnsent.value=0;f.maxUnsent.value=0;assert.deepEqual(f.filtered.value.map(r=>r.client.id),['0']);
 f.minUnsent.value=21;f.maxUnsent.value=20;assert.ok(f.rangeError.value);assert.equal(f.filtered.value.length,0);
 f.maxUnsent.value=-1;assert.ok(f.rangeError.value);
 f.reset();assert.equal(f.maxUnsent.value,'');assert.equal(f.filtered.value.length,5);
});
test('report period labels remain readable after loading the API codes',()=>{
 assert.equal(formatPeriodCode('2026Q3'),'III кв. 2026');assert.equal(formatPeriodCode('Y2025'),'2025 год');assert.equal(formatPeriodCode('unknown'),'unknown');
});
