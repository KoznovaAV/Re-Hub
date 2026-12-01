import { createApp } from "vue";
import App from "./App.js";
import {store,setToday} from './mock/data.js';
import {reloadWorkspace,request,actorIDs} from './composables/live-api.js';
import {pushToast} from './composables/useToast.js';
try {
 const config=await fetch('/app-config').then(r=>{if(!r.ok)throw new Error('Не удалось загрузить конфигурацию');return r.json()});
 store.live = config.live;
 store.session = config.live && config.session;
 if (store.live) {
  setToday(new Date().toISOString().slice(0,10));
  store.clients = [];
  if (store.session) {
   try {
    const identity = await request('/session');
    store.actor = Object.keys(actorIDs).find(key => actorIDs[key] === identity.id);
    store.signedIn = Boolean(store.actor);
   } catch (error) {
    if (error.status !== 401) throw error;
   }
  }
  if (!store.session || store.signedIn) await reloadWorkspace();
 }
}catch(error){store.live=true;store.session=true;store.clients=[];pushToast('Не удалось загрузить данные',error.message,'error');}
createApp(App).mount('#app');
