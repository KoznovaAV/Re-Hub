import { markRaw } from 'vue';
import { store, periods, users, formatPeriodCode, defaultReportPeriod } from '../mock/data.js';
import { cycleTitle } from './work-cycle.mjs';

export const actorIDs={admin:'00000000-0000-0000-0000-000000000001','operator-a':'00000000-0000-0000-0000-000000000002','operator-b':'00000000-0000-0000-0000-000000000003'};
const actorKey = id => (store.session ? id || null : Object.keys(actorIDs).find(key => actorIDs[key] === id) ?? null);
export function sessionAccount(user) {
 const name = user.display_name || user.username;
 return {...user, name, short:name.split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()};
}
export async function fetchOperators() {
 const {data} = await request('/operators');
 return Object.fromEntries(data.map(user=>[user.id,sessionAccount({...user,role:'operator'})]));
}
const day=value=>value?String(value).slice(0,10):null;
export async function request(path,{method='GET',body,actor=store.actor}={}){
 const headers=store.session ? {} : {'X-Role':users[actor]?.role??'operator','X-User-Id':actorIDs[actor]};
 if(body&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
 const response=await fetch('/api/v1'+path,{method,headers,body,signal:AbortSignal.timeout(60000)});
 const result = await response.json().catch(() => ({}));
 if (!response.ok) {
  if (store.session && path !== '/session' && ['SESSION_REQUIRED','PASSWORD_CHANGE_REQUIRED'].includes(result.code)) window.location.reload();
  const message = result.code === 'PARSER_ERROR'
   ? 'Не удалось обработать файл. Попробуйте ещё раз. Если ошибка повторится, сообщите команде поддержки.'
   : result.message ?? result.error ?? 'Запрос не выполнен';
  const error = new Error(message);
  error.status = response.status;
  error.code = result.code;
  throw error;
 }
 return result;
}
let generation = 0;
let workspaceChanges = null;
const clientRefreshes = new Map();

function workspaceClient(page, client) {
  const events = (page.events[client.id] ?? []).map(event => ({
    id: event.id, type: event.event_type, date: day(event.event_date), createdAt: event.created_at,
    result: event.result, text: event.comment ?? '',
    title: cycleTitle(event.result) ?? ({
      call: 'Звонок', email: 'Письмо', system: 'Изменение ответственного', claim: 'Претензионная работа',
    }[event.event_type] ?? 'Комментарий'),
    author: event.author_name ?? 'Система', promise: day(event.promised_at), promiseLabel: event.promise_label,
    callbackOn: day(event.callback_on), period: event.period_code, sliceDate: day(event.cycle_slice_date),
  }));
  const actions = (page.actions[client.id] ?? []).map(action => ({
    ...action, date: day(action.date), reason: action.comment,
  }));
  return {
    id: client.id, externalId: client.external_id, name: client.name, inn: client.inn, kpp: client.kpp,
    stage: client.stage, owner: actorKey(client.assigned_to), ownerName: store.session ? client.assigned_name : undefined,
    pool: client.in_pool, active: !client.inactive, inactive: client.inactive, excluded: client.excluded,
    joinedOn: day(client.joined_on), tags: client.tags ?? [], promise: day(client.promised_at),
    contact: {
      name: client.contact_name || 'Не указан', phone: client.contact_phone || '—',
      email: client.contact_email || '—', details: client.contact_details,
    },
    history: (page.history[client.id] ?? []).map(row => ({
      period: row.period_code, date: day(row.slice_date), total: row.total_docs, inherited: row.inherited,
      unsent: row.not_sent_docs, observed: true,
    })),
    events,
    claims: actions.filter(action => action.kind === 'claim'),
    sanctions: actions.filter(action => action.kind === 'sanction'),
    claimFollowups: actions.filter(action => action.kind === 'followup'),
  };
}

function mergeWorkspaceRows(items, changes) {
  const clients = new Map(items.map(item => [item.id, item]));
  for (const [id, client] of changes) {
    if (client) clients.set(id, client);
    else clients.delete(id);
  }
  return markRaw([...clients.values()]);
}

export async function syncCommittedChange(refresh = reloadWorkspace) {
  try {
    await refresh();
  } catch (error) {
    store.workspaceSyncError = error.message;
  }
}

async function refreshWorkspaceClient(client, actor) {
  const query = new URLSearchParams({ external_id: client.externalId, limit: '1' });
  const sequence = Symbol();
  clientRefreshes.set(client.id, sequence);
  try {
    const page = await request('/workspace?' + query, { actor });
    if (clientRefreshes.get(client.id) !== sequence || store.actor !== actor) return;
    const updated = page.data[0] ? workspaceClient(page, page.data[0]) : null;
    const changes = [[client.id, updated]];
    workspaceChanges?.set(client.id, updated);
    store.clients = mergeWorkspaceRows(store.clients, changes);
  } finally {
    if (clientRefreshes.get(client.id) === sequence) clientRefreshes.delete(client.id);
  }
}
export async function reloadWorkspace(){
 const token = ++generation;
 const changes = workspaceChanges = new Map();
 store.loading = true;
 try{
  const [p,s,operators]=await Promise.all([request('/periods'),request('/slices?limit=500'),store.session ? fetchOperators() : null]);
  const items=[];
  for(let offset=0;;){
   const page=await request('/workspace?limit=1000&offset='+offset);
   for (const client of page.data ?? []) items.push(workspaceClient(page, client));
   offset+=(page.data??[]).length;if(offset>=page.meta.total)break;if(!page.data.length)throw new Error('Неполная страница клиентов');
  }
  if(token!==generation)return;
  periods.splice(0,periods.length,...(p.data??[]).map(v=>({code:v.code,label:formatPeriodCode(v.code)})));
  store.snapshots = (s.data ?? []).map(slice => ({ ...slice, date: day(slice.slice_date) }));
  const dates = {};
  for (const slice of store.snapshots) {
    if (slice.date > (dates[slice.period_code] ?? '')) dates[slice.period_code] = slice.date;
  }
  store.periodDates = dates;
  // Live mutations replace this snapshot after the server commits.
  if(operators) store.operatorDirectory=operators;
  store.clients = mergeWorkspaceRows(items, changes);
  store.workspaceSyncError = '';
  store.importLog=(s.data??[]).map(v=>({id:v.id,date:day(v.slice_date),kind:'Срез',file:v.file_name,accepted:v.rows,errors:0}));
  if (!store.explicitReportPeriod || !periods.some(({ code }) => code === store.reportPeriod)) {
    store.explicitReportPeriod = false;
    store.reportPeriod = defaultReportPeriod(periods, dates);
  }
 } finally {
  if (token === generation) {
   workspaceChanges = null;
   store.loading = false;
  }
 }
}
export async function mutateClient(clientId,path,body,actor){
 if (store.workspaceSyncError) return { ok: false, message: 'Сначала обновите данные рабочего пространства.' };
 const client = store.clients.find(item => item.id === clientId);
 if (!client) return { ok: false, message: 'Клиент не найден' };
 let result;
 try {
  result = await request('/clients/' + encodeURIComponent(client.externalId) + path, { method: 'POST', body, actor });
 } catch (error) {
  return { ok: false, message: error.message };
 }
 await syncCommittedChange(() => refreshWorkspaceClient(client, actor ?? store.actor));
 const ownerName = store.session ? result.data?.assigned_name : users[store.clients.find(item => item.id === clientId)?.owner]?.name;
 return { ok: true, ...result, ownerName: ownerName || 'Свободен' };
}
export async function upload(file,kind,{preview=false,date,context,acceptPartial=false,previewToken}={}){
 const form=new FormData();form.append('file',file);if(date)form.append('snapshot_date',date);
 if(context)form.append('context',context);form.append('accept_partial',String(acceptPartial));
 if(previewToken)form.append('preview_token',previewToken);
 return request((kind==='clients'?'/clients/import':'/slices')+(preview?'?preview=true':''),{method:'POST',body:form});
}
