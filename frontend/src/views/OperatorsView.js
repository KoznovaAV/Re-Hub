import { onMounted, reactive, ref } from 'vue';
import UiButton from '../components/UiButton.js';
import UiModal from '../components/UiModal.js';
import { fetchOperators, reloadWorkspace, request } from '../composables/live-api.js';
import { store } from '../mock/data.js';
import { pushToast } from '../composables/useToast.js';

const statusLabels = {active:'Активен', pending:'Ожидает смены пароля', disabled:'Отключён'};

export default {
  components: {UiButton, UiModal},
  setup() {
    const operators = ref([]);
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
    return {operators, statusLabels, loading, busy, error, actionError, creating, disabling, form,
      refresh, create, closeCreate, confirmDisable, disable};
  },
  template: `
    <section class="page">
      <header class="page__header">
        <div><h1>Операторы</h1><p class="page__subtitle">Учётные записи сотрудников</p></div>
        <UiButton variant="primary" @click="creating=true">Добавить оператора</UiButton>
      </header>
      <p v-if="loading" role="status">Загружаем операторов…</p>
      <div v-else-if="error" role="alert">
        <p>{{error}}</p><UiButton variant="secondary" @click="refresh">Повторить загрузку</UiButton>
      </div>
      <div v-else class="card table-scroll">
        <table class="table">
          <thead><tr><th>Имя</th><th>Логин</th><th>Статус</th><th>Действия</th></tr></thead>
          <tbody>
            <tr v-for="operator in operators" :key="operator.id">
              <td>{{operator.name}}</td><td>{{operator.username}}</td><td>{{statusLabels[operator.status]}}</td>
              <td><UiButton v-if="operator.status !== 'disabled'" size="sm" variant="secondary" @click="confirmDisable(operator)">Отключить</UiButton></td>
            </tr>
            <tr v-if="!operators.length"><td colspan="4">Операторы ещё не добавлены.</td></tr>
          </tbody>
        </table>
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
      <UiModal :open="Boolean(disabling)" title="Отключить оператора" @close="!busy && (disabling=null)">
        <p><strong>{{disabling?.name}}</strong> потеряет доступ. Клиенты, доступные для обзвона, вернутся в общий пул. История сохранится.</p>
        <p v-if="actionError" class="field__error" role="alert">{{actionError}}</p>
        <template #footer><UiButton :loading="busy" @click="disable">Подтвердить отключение</UiButton></template>
      </UiModal>
    </section>`,
};
