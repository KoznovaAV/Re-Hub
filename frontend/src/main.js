import { createApp } from 'vue';
import App from './App.js';
import { store, setToday } from './mock/data.js';
import { reloadWorkspace, request, actorIDs } from './composables/live-api.js';

async function boot() {
  const response = await fetch('/app-config', {signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('Не удалось загрузить конфигурацию');
  const config = await response.json();
  store.live = config.live;
  store.session = config.live && config.session;
  if (store.live) {
    setToday(new Date().toISOString().slice(0,10));
    store.clients = [];
    store.importLog = [];
    if (store.session) {
      try {
        const identity = await request('/session');
        store.actor = Object.keys(actorIDs).find(key => actorIDs[key] === identity.id);
        store.signedIn = Boolean(store.actor);
      } catch (error) {
        if (error.status !== 401) throw error;
      }
    }
  }
  store.initialLoad = store.live && (!store.session || store.signedIn);
  createApp(App).mount('#app');
  if (store.initialLoad) {
    try { await reloadWorkspace(); }
    catch (error) { store.workspaceError = error.message; }
    finally { store.initialLoad = false; }
  }
}
boot().catch(error => {
  document.getElementById('boot-status').textContent = error.message;
  const retry = document.getElementById('boot-retry');
  retry.hidden = false;
  retry.onclick = () => window.location.reload();
});
