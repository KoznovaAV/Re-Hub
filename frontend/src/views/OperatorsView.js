import { computed, onMounted, reactive, ref } from 'vue';
import OperatorActivity from './OperatorActivity.js';
import UiBadge from '../components/UiBadge.js';
import UiButton from '../components/UiButton.js';
import UiModal from '../components/UiModal.js';
import { fetchOperators, reloadWorkspace, request } from '../composables/live-api.js';
import { store } from '../mock/data.js';
import { pushToast } from '../composables/useToast.js';

const statusLabels = {active:'Активен', pending:'Ожидает смены пароля', disabled:'Отключён'};
const statusTones = {active:'success', pending:'warning', disabled:'neutral'};

export default {
  components: {OperatorActivity, UiBadge, UiButton, UiModal},
  emits: ['open-client'],
  setup() {
    const operators = ref([]);
    const tab = ref('accounts');
    const status = ref('all');
    const visible = computed(() => operators.value.filter(operator => status.value === 'all' || operator.status === status.value));
    const restoring = ref(null);
    const passwordAction = computed(() => restoring.value?.status === 'disabled' ? 'Восстановить доступ' : 'Сбросить пароль');
    const temporaryPassword = ref('');
    const loading = ref(true);
    const busy = ref(false);
    const error = ref('');
    const actionError = ref('');
    const creating = ref(false);
    const disabling = ref(null);
    const form = reactive({display_name:'', username:'', temporary_password:''});

    async function refresh() {
      error.value = '';
      loading.value = true;
      try {
        store.operatorDirectory = await fetchOperators();
        operators.value = Object.values(store.operatorDirectory);
      } catch (failure) {
        error.value = failure.message;
      } finally {
        loading.value = false;
      }
    }

    function closeCreate() {
      if (busy.value) return;
      creating.value = false;
      Object.assign(form, {display_name:'', username:'', temporary_password:''});
      actionError.value = '';
    }

    async function create() {
      if (busy.value) return;
      busy.value = true;
      actionError.value = '';
      try {
        const account = await request('/operators', {method:'POST', body:{...form}});
        creating.value = false;
        Object.assign(form, {display_name:'', username:'', temporary_password:''});
        pushToast('Оператор добавлен', `Логин для первого входа — ${account.username}.`);
        await refresh();
      } catch (failure) {
        actionError.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    function openRestore(operator) {
      actionError.value = '';
      temporaryPassword.value = '';
      restoring.value = operator;
    }

    function closeRestore() {
      if (busy.value) return;
      restoring.value = null;
      temporaryPassword.value = '';
    }

    async function restore() {
      if (busy.value || !restoring.value) return;
      busy.value = true;
      actionError.value = '';
      try {
        const recovering = restoring.value.status === 'disabled';
        const path = recovering ? 'restore' : 'reset-password';
        await request(`/operators/${restoring.value.id}/${path}`, {
          method: 'POST', body: { temporary_password: temporaryPassword.value },
        });
        restoring.value = null;
        temporaryPassword.value = '';
        pushToast(recovering ? 'Доступ восстановлен' : 'Пароль сброшен', 'При первом входе оператору нужно сменить временный пароль.');
        await refresh();
      } catch (failure) {
        actionError.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    function confirmDisable(operator) {
      actionError.value = '';
      disabling.value = operator;
    }

    async function disable() {
      if (busy.value || !disabling.value) return;
      busy.value = true;
      actionError.value = '';
      try {
        const result = await request(`/operators/${disabling.value.id}/disable`, {method:'POST'});
        disabling.value = null;
        pushToast('Оператор отключён', `Клиентов возвращено в пул — ${result.returned_to_pool}.`);
        await refresh();
        try { await reloadWorkspace(); }
        catch (failure) { pushToast('Не удалось обновить клиентов', failure.message, 'error'); }
      } catch (failure) {
        actionError.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    onMounted(refresh);
    return {visible, status, tab, restoring, passwordAction, statusTones, temporaryPassword, openRestore, closeRestore, restore, statusLabels, loading, busy, error, actionError, creating, disabling, form,
      refresh, create, closeCreate, confirmDisable, disable};
  },
  template: `
    <section class="page">
      <header class="page__header">
        <div><h1>Операторы</h1><p class="page__subtitle">Учётные записи сотрудников</p></div>
        <UiButton v-if="tab === 'accounts'" variant="primary" @click="creating=true">Добавить оператора</UiButton>
      </header>
      <div class="row row--wrap operator-tabs" aria-label="Разделы операторов">
        <UiButton :variant="tab === 'accounts' ? 'primary' : 'secondary'" :aria-pressed="tab === 'accounts'" @click="tab='accounts'">Учётные записи</UiButton>
        <UiButton :variant="tab === 'work' ? 'primary' : 'secondary'" :aria-pressed="tab === 'work'" @click="tab='work'">Работа за день</UiButton>
      </div>
      <OperatorActivity v-if="tab === 'work'" @open-client="$emit('open-client',$event)" />
      <div v-else class="section">
      <label class="field operator-toolbar operator-status-filter">Статус учётной записи
        <select class="input" v-model="status"><option value="all">Все</option><option v-for="(label,key) in statusLabels" :key="key" :value="key">{{label}}</option></select>
      </label>
      <p v-if="loading" role="status">Загружаем операторов…</p>
      <div v-else-if="error" role="alert">
        <p>{{error}}</p><UiButton variant="secondary" @click="refresh">Повторить загрузку</UiButton>
      </div>
      <div v-else class="card table-scroll">
        <table class="table table--wide operator-table">
          <thead>
            <tr>
              <th scope="col">Имя</th>
              <th scope="col">Логин</th>
              <th scope="col">Статус</th>
              <th scope="col" class="operator-table__actions">Действия</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="operator in visible" :key="operator.id">
              <td class="operator-table__name">{{operator.name}}</td>
              <td class="operator-table__name">{{operator.username}}</td>
              <td><UiBadge :tone="statusTones[operator.status]">{{statusLabels[operator.status]}}</UiBadge></td>
              <td class="operator-table__actions"><div class="row row--wrap operator-actions">
                <UiButton v-if="operator.status === 'disabled'" size="sm" variant="secondary" @click="openRestore(operator)">Восстановить</UiButton>
                <template v-else>
                  <UiButton size="sm" variant="secondary" @click="openRestore(operator)">Сбросить пароль</UiButton>
                  <UiButton size="sm" variant="secondary" @click="confirmDisable(operator)">Отключить</UiButton>
                </template>
              </div></td>
            </tr>
            <tr v-if="!visible.length"><td colspan="4">Нет операторов с выбранным статусом.</td></tr>
          </tbody>
        </table>
      </div>
      </div>
      <UiModal :open="creating" title="Новый оператор" @close="closeCreate">
        <form id="create-operator" class="form-grid" @submit.prevent="create">
          <label class="field">Имя оператора<input v-model="form.display_name" class="input" required maxlength="100"></label>
          <label class="field">Логин<input v-model.trim="form.username" class="input" required minlength="3" maxlength="64" autocomplete="off" autocapitalize="none"></label>
          <label class="field">Временный пароль<input v-model="form.temporary_password" class="input" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
          <p>Передайте пароль лично. При первом входе оператор задаст свой.</p>
          <p v-if="actionError" class="field__error" role="alert">{{actionError}}</p>
        </form>
        <template #footer><button type="submit" form="create-operator" class="btn btn--primary" :disabled="busy">{{busy ? 'Добавляем…' : 'Создать аккаунт'}}</button></template>
      </UiModal>
      <UiModal :open="Boolean(restoring)" :title="passwordAction" @close="closeRestore">
        <form id="restore-operator" class="form-grid" @submit.prevent="restore">
          <p>Оператор {{restoring?.name}} войдёт с прежним логином и задаст свой пароль. Текущие сеансы завершатся.</p>
          <label class="field">Временный пароль<input v-model="temporaryPassword" class="input" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
          <p v-if="actionError" class="field__error" role="alert">{{actionError}}</p>
        </form>
        <template #footer><button type="submit" form="restore-operator" class="btn btn--primary" :disabled="busy">{{passwordAction}}</button></template>
      </UiModal>
      <UiModal :open="Boolean(disabling)" title="Отключить оператора" @close="!busy && (disabling=null)">
        <p><strong>{{disabling?.name}}</strong> потеряет доступ. Клиенты, доступные для обзвона, вернутся в общий пул. История сохранится.</p>
        <p v-if="actionError" class="field__error" role="alert">{{actionError}}</p>
        <template #footer><UiButton :loading="busy" @click="disable">Подтвердить отключение</UiButton></template>
      </UiModal>
    </section>`,
};
