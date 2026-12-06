import { ref, watch } from 'vue';
import UiButton from '../components/UiButton.js';
import { request } from '../composables/live-api.js';
import { TODAY } from '../mock/data.js';

export default {
  components: { UiButton },
  emits: ['open-client'],
  setup() {
    const date = ref(TODAY);
    const summary = ref([]);
    const calls = ref([]);
    const selected = ref(null);
    const loading = ref(false);
    const callsLoading = ref(false);
    const error = ref('');
    const callsError = ref('');
    const more = ref(false);
    let summaryRequest = 0;
    let callsRequest = 0;

    async function loadSummary() {
      const current = ++summaryRequest;
      ++callsRequest;
      summary.value = [];
      selected.value = null;
      error.value = '';
      loading.value = Boolean(date.value);
      if (!date.value) return;
      try {
        const { data } = await request('/operators/activity?' + new URLSearchParams({ date: date.value }));
        if (current === summaryRequest) summary.value = data;
      } catch (failure) {
        if (current === summaryRequest) error.value = failure.message;
      } finally {
        if (current === summaryRequest) loading.value = false;
      }
    }

    async function showCalls(operator, append = false) {
      const current = ++callsRequest;
      selected.value = operator;
      callsError.value = '';
      if (!append) {
        calls.value = [];
        more.value = false;
      }
      callsLoading.value = true;
      try {
        const query = new URLSearchParams({
          date: date.value, operator_id: operator.id, offset: String(calls.value.length),
        });
        const response = await request('/operators/activity?' + query);
        if (current === callsRequest) {
          calls.value = [...calls.value, ...response.data];
          more.value = response.has_more;
        }
      } catch (failure) {
        if (current === callsRequest) callsError.value = failure.message;
      } finally {
        if (current === callsRequest) callsLoading.value = false;
      }
    }

    watch(date, loadSummary, { immediate: true });
    return { date, summary, calls, selected, loading, callsLoading, error, callsError, more, loadSummary, showCalls };
  },
  template: `
    <section class="section" aria-label="Работа операторов">
      <div class="row row--wrap operator-toolbar operator-activity-filter">
        <label class="field">Дата звонка<input class="input" type="date" v-model="date"></label>
        <UiButton variant="secondary" :disabled="!date || loading" @click="loadSummary">Обновить</UiButton>
      </div>
      <p v-if="loading" role="status">Загружаем сводку…</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <p v-else-if="!date">Выберите дату.</p>
      <p v-else-if="!summary.length">За этот день нет данных по операторам.</p>
      <div v-else class="card table-scroll">
        <table class="table">
          <thead><tr><th>Оператор</th><th>Клиентов с результатом</th><th>Попыток</th><th>Дозвонов</th><th>Недозвонов</th><th>Действия</th></tr></thead>
          <tbody><tr v-for="operator in summary" :key="operator.id">
            <td>{{operator.display_name}}</td><td>{{operator.clients}}</td><td>{{operator.calls}}</td>
            <td>{{operator.reached}}</td><td>{{operator.missed}}</td>
            <td><UiButton v-if="operator.calls" size="sm" variant="secondary" :aria-label="'Звонки: ' + operator.display_name" @click="showCalls(operator)">Звонки</UiButton></td>
          </tr></tbody>
        </table>
      </div>
      <div v-if="selected" class="section">
        <h2>Звонки · {{selected.display_name}}</h2>
        <div v-if="calls.length" class="card table-scroll">
          <table class="table">
            <thead><tr><th>Клиент</th><th>Результат звонка</th><th>Дата перезвона</th><th></th></tr></thead>
            <tbody><tr v-for="call in calls" :key="call.id">
              <td>{{call.client_name || call.external_id}} <span v-if="call.client_name" class="muted small">{{call.external_id}}</span></td>
              <td>{{call.result || '—'}}</td><td>{{call.callback_on || '—'}}</td>
              <td><UiButton size="sm" variant="secondary" @click="$emit('open-client',call.client_id)">Карточка</UiButton></td>
            </tr></tbody>
          </table>
        </div>
        <p v-if="callsLoading" role="status">Загружаем звонки…</p>
        <p v-else-if="callsError" role="alert">{{callsError}}</p>
        <p v-else-if="!calls.length">Звонки за этот день отсутствуют.</p>
        <UiButton v-if="more" size="sm" variant="secondary" :disabled="callsLoading" @click="showCalls(selected,true)">Ещё звонки</UiButton>
      </div>
    </section>
  `,
};
