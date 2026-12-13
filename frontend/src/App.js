import BrandMark from './components/BrandMark.js';
import ThemeButton from './components/ThemeButton.js';
import {reloadWorkspace,request} from "./composables/live-api.js";
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { accountDetails, defaultReportPeriod, periods, selectReportPeriod, store, users } from "./mock/data.js";
import { pushToast, dismissToast, toasts } from "./composables/useToast.js";
import AppSidebar from "./components/AppSidebar.js";
import AppTopbar from "./components/AppTopbar.js";
import UiToastStack from "./components/UiToastStack.js";
import DashboardView from "./views/DashboardView.js";
import ClientsView from "./views/ClientsView.js";
import WorkView from "./views/WorkView.js";
import HistoryView from "./views/HistoryView.js";
import ClientCardView from "./views/ClientCardView.js";
import ImportView from "./views/ImportView.js";
import OperatorsView from "./views/OperatorsView.js";

const mainSections = ['dashboard', 'clients', 'work', 'history', 'import', 'operators'];
const listSections = ['dashboard', 'clients', 'work', 'history'];

export default defineComponent({
  name: "App",
  components: {
    BrandMark, ThemeButton, AppSidebar,
    AppTopbar,
    UiToastStack,
    DashboardView,
    ClientsView,
    WorkView,
    HistoryView,
    ClientCardView,
    ImportView,
    OperatorsView,
  },
  setup() {
    const view = ref(store.signedIn && accountDetails(store.actor)?.role !== "admin" ? "work" : "dashboard");
    const selectedId = ref("");
    const actor = ref(store.signedIn ? store.actor : "admin");
    const isAdmin = computed(() => accountDetails(actor.value)?.role === "admin");
    const lastList = ref("clients");
    const archiveGroup = ref("all");
    const workTab = ref("");

    function allowedView(page) {
      if (page === 'client') return page;
      return isAdmin.value && mainSections.includes(page) ? page : isAdmin.value ? 'dashboard' : 'work';
    }

    function restoreRoute() {
      const [path, query] = window.location.hash.slice(1).split('?', 2);
      const [page, id] = path.split('/');
      const params = new URLSearchParams(query);
      const defaultView = isAdmin.value ? 'dashboard' : 'work';
      view.value = allowedView(page === 'client' && !id ? defaultView : page);
      selectedId.value = view.value === 'client' ? id : '';
      lastList.value = listSections.includes(view.value) ? view.value :
        allowedView(params.get('from') || (isAdmin.value ? 'clients' : 'work'));
      const documents = params.get('documents');
      const queue = params.get('queue');
      archiveGroup.value = ['waiting', 'overdue', 'received'].includes(documents) ? documents : 'all';
      workTab.value = ['mine', 'work', 'due', 'free', 'completed'].includes(queue) && !(queue === 'mine' && isAdmin.value) ? queue : '';
      const period = params.get('period');
      if (period) selectReportPeriod(period);
      else if (store.live) {
        store.explicitReportPeriod = false;
        store.reportPeriod = defaultReportPeriod(periods, store.periodDates);
      }
    }

    function saveRoute(replace = false) {
      const params = new URLSearchParams();
      if (store.explicitReportPeriod && store.reportPeriod) params.set('period', store.reportPeriod);
      if (view.value === 'client') params.set('from', lastList.value);
      if (archiveGroup.value !== 'all' && ['clients', 'client'].includes(view.value)) params.set('documents', archiveGroup.value);
      if (workTab.value && ['work', 'client'].includes(view.value)) params.set('queue', workTab.value);
      const path = view.value === 'client' ? 'client/' + selectedId.value : view.value;
      const hash = '#' + path + (params.size ? '?' + params : '');
      if (hash !== window.location.hash) {
        window.history[replace ? 'replaceState' : 'pushState'](null, '', hash);
      }
    }

    restoreRoute();
    onMounted(() => window.addEventListener('popstate', restoreRoute));
    onBeforeUnmount(() => window.removeEventListener('popstate', restoreRoute));
    watch([() => store.reportPeriod, workTab, archiveGroup], () => {
      if (!store.initialLoad && window.location.hash) saveRoute(true);
    });

    function scrollTop() {
      window.scrollTo({top:0, behavior:'instant'});
    }
    async function loadInitial() {
      store.workspaceError = '';
      store.initialLoad = true;
      try { await reloadWorkspace(); }
      catch(error) { store.workspaceError = error.message; }
      finally { store.initialLoad = false; }
    }

    const selectedClient = computed(() => store.clients.find((client) => client.id === selectedId.value) ?? null);

    function navigate(next, group) {
      if (accountDetails(actor.value)?.role !== "admin" && !["work", "client"].includes(next)) next = "work";
      if (next === "import" && accountDetails(actor.value)?.role !== "admin") {
        pushToast("Нет доступа", "Импорт доступен только администратору.", "warning");
        return;
      }
      if (listSections.includes(next)) lastList.value = next;
      if (next === "clients" && group) archiveGroup.value = group;
      view.value = next;
      if (next !== "client") selectedId.value = "";
      saveRoute();
      scrollTop();
    }

    function openClient(id) {
      selectedId.value = id;
      view.value = "client";
      saveRoute();
      scrollTop();
    }

    async function setActor(value) {
 store.actor=value;
 if(store.live){store.clients=[];try{await reloadWorkspace();}catch(e){pushToast("Не удалось загрузить данные",e.message,"error");}}
      actor.value = value;
      workTab.value = "";
      lastList.value = value === "admin" ? "clients" : "work";
      view.value = value === "admin" ? "dashboard" : "work";
      selectedId.value = "";
      saveRoute(true);
      pushToast("Пользователь переключён", `Текущая роль: ${users[value].name}.`, "info");
    }

    const login = ref("");
    const password = ref("");
    const sessionError = ref("");
    const submitting = ref(false);
    const temporaryPassword = ref("");
    const newPassword = ref("");

    async function changeSession(path, body) {
      submitting.value = true;
      sessionError.value = "";
      try {
        await request(path, { method: "POST", body });
        if (path === "/session/logout") window.history.replaceState(null, '', window.location.pathname);
        window.location.reload();
      } catch (error) {
        sessionError.value = error.message;
      } finally {
        submitting.value = false;
        password.value = "";
        temporaryPassword.value = "";
        newPassword.value = "";
      }
    }

    return {
      login, password, sessionError, submitting, temporaryPassword, newPassword,
      changePassword: () => changeSession("/session/password", { temporary_password: temporaryPassword.value, new_password: newPassword.value }),
      signIn: () => changeSession("/session/login", { username: login.value, password: password.value }),
      signOut: () => changeSession("/session/logout"),
      view,
      selectedId,
      actor,
      isAdmin,
      lastList,
      archiveGroup,
      workTab,
      loadInitial,
      clientCount: computed(() => store.clients.length),
      selectedClient,
      navigate,
      openClient,
      setActor,
      toasts,
      dismissToast,
      store,
    };
  },
  template: `
    <main v-if="store.session && (!store.signedIn || store.identity?.must_change_password)" class="login-page">
      <section class="login-card">
        <div class="login-art" aria-hidden="true"></div>
        <div class="login-content"><div class="login-brand"><BrandMark/><ThemeButton/></div>
          <form v-if="store.identity?.must_change_password" class="login-form" @submit.prevent="changePassword">
            <h1>Задайте новый пароль</h1><p class="page__subtitle">После сохранения войдите с новым паролем.</p>
            <label>Временный пароль<input v-model="temporaryPassword" class="input" type="password" required autocomplete="current-password"></label>
            <label>Новый пароль<input v-model="newPassword" class="input" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
            <p v-if="sessionError" class="field__error" role="alert">{{sessionError}}</p>
            <button type="submit" class="btn btn--primary" :disabled="submitting">Сохранить пароль</button>
            <button type="button" class="btn btn--secondary" :disabled="submitting" @click="signOut">Выйти</button>
          </form>
          <form v-else class="login-form" @submit.prevent="signIn">
            <h1>Вход в Re:Hub</h1><p class="page__subtitle">Рабочее пространство Контур КЦР</p>
            <label>Логин<input v-model="login" class="input" required autocomplete="username"></label>
            <label>Пароль<input v-model="password" class="input" type="password" required autocomplete="current-password"></label>
            <p v-if="sessionError" class="field__error" role="alert">{{sessionError}}</p>
            <button class="btn btn--primary" :disabled="submitting">{{submitting ? 'Входим…' : 'Войти'}}</button>
          </form>
        </div>
      </section>
      <UiToastStack :toasts="toasts" @dismiss="dismissToast" />
    </main>
    <div v-else :class="['app', isAdmin ? '' : 'app--operator']">

      <AppSidebar
        :view="view"
        :actor="actor"
        :client-count="clientCount"
        @navigate="navigate($event, 'all')"
      />
      <div class="app__main">
        <AppTopbar
          :view="view"
          :client-name="selectedClient ? selectedClient.name : ''"
          :actor="actor"
          :session="store.session"
          @logout="signOut"
          @update:actor="setActor"
          @navigate="navigate"
        />
        <p v-if="sessionError" role="alert">{{ sessionError }}</p>
        <div v-if="store.workspaceSyncError" class="load-notice" role="status">
          Изменение сохранено. Чтобы увидеть результат, обновите данные.
          <button class="btn btn--secondary btn--sm" :disabled="store.loading" @click="loadInitial">Обновить данные</button>
        </div>
        <p v-if="store.loading && !store.initialLoad" class="load-notice" role="status">Обновляем данные…</p>
        <div v-if="store.initialLoad" class="page" role="status">Загружаем рабочее пространство…</div>
        <section v-else-if="store.workspaceError" class="page" role="alert"><h2>Не удалось загрузить данные</h2><p>{{store.workspaceError}}</p><button class="btn btn--secondary" @click="loadInitial">Повторить загрузку</button></section>
        <OperatorsView v-else-if="view === 'operators' && store.session && store.identity.role === 'admin'" @open-client="openClient" />
        <DashboardView
          v-else-if="view === 'dashboard'"
          :clients="store.clients"
          :actor="actor"
          @open-client="openClient"
          @navigate="navigate"
        />
        <ClientsView
          v-else-if="view === 'clients'"
          v-model:archive-group="archiveGroup"
          :clients="store.clients"
          :actor="actor"
          @open-client="openClient"
          @navigate="navigate"
        />
        <WorkView
          v-else-if="view === 'work'"
          v-model:tab="workTab"
          :key="actor"
          :clients="store.clients"
          :actor="actor"
          @open-client="openClient"
        />
        <HistoryView
          v-else-if="view === 'history'"
          :clients="store.clients"
          @open-client="openClient"
          @navigate="navigate"
        />
        <ClientCardView
          v-else-if="view === 'client'"
          :client-id="selectedId"
          :clients="store.clients"
          :actor="actor"
          @back="navigate(lastList)"
          @open-client="openClient"
        />
        <ImportView
          v-else-if="view === 'import'"
          :actor="actor"
          @navigate="navigate"
          @open-client="openClient"
        />
      </div>
      <UiToastStack :toasts="toasts" @dismiss="dismissToast" />
    </div>
  `,
});
