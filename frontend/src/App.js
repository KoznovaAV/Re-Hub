import BrandMark from './components/BrandMark.js';
import ThemeButton from './components/ThemeButton.js';
import AssistantPanel from './components/AssistantPanel.js';
import {reloadWorkspace,request} from "./composables/live-api.js";
import { computed, defineComponent, ref } from "vue";
import { store, users } from "./mock/data.js";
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

export default defineComponent({
  name: "App",
  components: {
    BrandMark, ThemeButton, AssistantPanel, AppSidebar,
    AppTopbar,
    UiToastStack,
    DashboardView,
    ClientsView,
    WorkView,
    HistoryView,
    ClientCardView,
    ImportView,
  },
  setup() {
    const view = ref(store.signedIn && store.actor !== "admin" ? "work" : "dashboard");
    const selectedId = ref("");
    const actor = ref(store.signedIn ? store.actor : "admin");
    const lastList = ref("clients");
    const archiveGroup = ref("all");

    const assistantOpen = ref(false);
    function scrollTop() {
      window.scrollTo({top:0, behavior:'instant'});
    }
    function assist() {
      if (!store.workspaceError && !store.initialLoad) assistantOpen.value = !assistantOpen.value;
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
      if (actor.value !== "admin" && !["work", "client"].includes(next)) next = "work";
      if (next === "import" && actor.value !== "admin") {
        pushToast("Нет доступа", "Импорт доступен только администратору.", "warning");
        return;
      }
      if (["dashboard", "clients", "work", "history"].includes(next)) lastList.value = next;
      if (next === "clients" && group) archiveGroup.value = group;
      view.value = next;
      if (next !== "client") selectedId.value = "";
      scrollTop();
    }

    function openClient(id) {
      assistantOpen.value = false;
      selectedId.value = id;
      view.value = "client";
      scrollTop();
    }

    async function setActor(value) {
 assistantOpen.value=false;
 store.actor=value;
 if(store.live){store.clients=[];try{await reloadWorkspace();}catch(e){pushToast("Не удалось загрузить данные",e.message,"error");}}
      actor.value = value;
      lastList.value = value === "admin" ? "clients" : "work";
      view.value = value === "admin" ? "dashboard" : "work";
      selectedId.value = "";
      if (value !== "admin" && view.value === "import") view.value = "dashboard";
      pushToast("Пользователь переключён", `Текущая роль: ${users[value].name}.`, "info");
    }

    const login = ref("");
    const password = ref("");
    const sessionError = ref("");
    const submitting = ref(false);

    async function changeSession(path, body) {
      submitting.value = true;
      sessionError.value = "";
      try {
        await request(path, { method: "POST", body });
        window.location.reload();
      } catch (error) {
        sessionError.value = error.message;
      } finally {
        submitting.value = false;
        password.value = "";
      }
    }

    return {
      login, password, sessionError, submitting,
      signIn: () => changeSession("/session/login", { username: login.value, password: password.value }),
      signOut: () => changeSession("/session/logout"),
      view,
      selectedId,
      actor,
      lastList,
      archiveGroup,
      assistantOpen, assist, loadInitial,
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
    <main v-if="store.session && !store.signedIn" class="login-page">
      <section class="login-card">
        <div class="login-art" aria-hidden="true"></div>
        <div class="login-content"><div class="login-brand"><BrandMark/><ThemeButton/></div>
          <form class="login-form" @submit.prevent="signIn">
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
    <div v-else class="app">

      <AppSidebar
        :busy="store.initialLoad || Boolean(store.workspaceError)"
        :view="view"
        :actor="actor"
        @assist="assist"
        :client-count="clientCount"
        @navigate="navigate($event, 'all')"
      />
      <div class="app__main">
        <AppTopbar
          :busy="store.initialLoad || Boolean(store.workspaceError)"
          :view="view"
          :client-name="selectedClient ? selectedClient.name : ''"
          :actor="actor"
          :session="store.session"
          @assist="assist"
          @logout="signOut"
          @update:actor="setActor"
          @navigate="navigate"
        />
        <p v-if="sessionError" role="alert">{{ sessionError }}</p>
        <p v-if="store.loading && !store.initialLoad" class="load-notice" role="status">Обновляем данные…</p>
        <div v-if="store.initialLoad" class="page" role="status">Загружаем рабочее пространство…</div>
        <section v-else-if="store.workspaceError" class="page" role="alert"><h2>Не удалось загрузить данные</h2><p>{{store.workspaceError}}</p><button class="btn btn--secondary" @click="loadInitial">Повторить загрузку</button></section>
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
      <AssistantPanel v-if="assistantOpen" :key="actor" :actor="actor" @close="assistantOpen=false" @open-client="openClient"/>
      <UiToastStack :toasts="toasts" @dismiss="dismissToast" />
    </div>
  `,
});
