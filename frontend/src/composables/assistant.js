import { clientMetrics, periodLabel } from '../mock/data.js';
import { eligibleForCall } from './call-list.mjs';

// Small nearest-example classifier. Character trigrams tolerate common Russian endings.
const topics = {
  documents: ['Сколько документов не передано', 'Какой долг по документам', 'Остаток непереданных документов', 'Сколько документов осталось передать'],
  missing: ['Кто без среза', 'Сколько клиентов без наблюдения', 'У кого нет данных за период', 'Какие клиенты пропали из среза'],
  queue: ['Кого можно взять в работу', 'Свободный пул клиентов', 'Кто доступен для обзвона', 'Есть свободные клиенты'],
  mine: ['Какие клиенты закреплены за мной', 'Сколько клиентов у меня в работе', 'Мои клиенты', 'За кого я отвечаю'],
  candidates: ['Сколько кандидатов на обзвон', 'Кто подходит для списка обзвона', 'Какие клиенты кандидаты'],
};
export function suggestions(actor) {
  return actor === 'admin' ? [topics.candidates[0], topics.documents[0], topics.missing[0]] : [topics.mine[0], topics.queue[0], topics.documents[0]];
}
function features(text) {
  const values = new Set();
  for (const word of text.toLowerCase().replaceAll('ё','е').match(/[а-яa-z0-9]+/g) ?? []) {
    if(word.length < 3) continue;
    const token='^'+word+'$';
    for(let i=0;i<token.length-2;i++) values.add(token.slice(i,i+3));
  }
  return values;
}
const corpus = Object.entries(topics).flatMap(([topic,examples]) => examples.map(example => ({topic,vector:features(example)})));
export function classify(text, actor) {
  const vector=features(text);
  let best=null, score=0;
  for (const item of corpus) {
    if ((actor==='admin' && item.topic==='mine') || (actor!=='admin' && item.topic==='candidates')) continue;
    let common=0;
    for (const term of vector) if(item.vector.has(term)) common++;
    const similarity=common/Math.sqrt(vector.size*item.vector.size || 1);
    if(similarity>score) { score=similarity; best=item.topic; }
  }
  return score>=0.46 ? best : null;
}
export function answer(question, clients, actor, period, date) {
  const topic=classify(question,actor);
  if (!topic) return {text:'Могу посчитать документы и показать клиентов по текущему периоду. Выберите один из вопросов ниже.',clients:[]};
  let value=0;
  const matches=[];
  for(const client of clients) {
    const metrics=clientMetrics(client,period);
    let include=false;
    switch(topic) {
      case 'documents': include=!metrics.missing && metrics.unsent>0; break;
      case 'missing': include=metrics.missing; break;
      case 'mine': include=client.owner===actor; break;
      case 'queue': include=metrics.free; break;
      case 'candidates': include=!client.owner && eligibleForCall(client,period,date); break;
    }
    if (include) {
      value += topic==='documents' ? metrics.unsent : 1;
      if(matches.length<5) matches.push({id:client.id,name:client.name});
    }
  }
  const label={documents:'Непереданных документов',missing:'Клиентов без среза',mine:'Закреплено за вами',queue:'В свободном пуле',candidates:'Кандидатов на обзвон'}[topic];
  return {text:label+' — '+value.toLocaleString('ru-RU')+'.',source:periodLabel(period) || 'Период не выбран',clients:matches};
}
