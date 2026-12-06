import { ref, watch } from 'vue';
import UiButton from '../components/UiButton.js';
import { request } from '../composables/live-api.js';
import { formatDate, TODAY } from '../mock/data.js';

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
    return { date, summary, calls, selected, loading, callsLoading, error, callsError, more, loadSummary, showCalls, formatDate };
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
        <table class="table table--wide operator-table operator-table--summary">
          <thead>
            <tr>
              <th scope="col">Оператор</th>
              <th scope="col" class="table__num">Клиентов с результатом</th>
              <th scope="col" class="table__num">Попыток</th>
              <th scope="col" class="table__num">Дозвонов</th>
              <th scope="col" class="table__num">Недозвонов</th>
              <th scope="col" class="operator-table__actions">Действия</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="operator in summary" :key="operator.id">
              <td class="operator-table__name">{{operator.display_name}}</td>
              <td class="table__num">{{operator.clients}}</td>
              <td class="table__num">{{operator.calls}}</td>
              <td class="table__num">{{operator.reached}}</td>
              <td class="table__num">{{operator.missed}}</td>
              <td class="operator-table__actions">
                <UiButton v-if="operator.calls" size="sm" variant="secondary" :aria-label="'Звонки: ' + operator.display_name" @click="showCalls(operator)">Звонки</UiButton>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <section v-if="selected" class="stack operator-calls" aria-labelledby="operator-calls-title">
        <h2 id="operator-calls-title">Звонки · {{selected.display_name}}</h2>
        <div v-if="calls.length" class="card table-scroll">
          <table class="table operator-table operator-table--calls">
            <thead>
              <tr>
                <th scope="col">Клиент</th>
                <th scope="col">Результат звонка</th>
                <th scope="col">Дата перезвона</th>
                <th scope="col" class="operator-table__actions">Действия</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="call in calls" :key="call.id">
                <td class="operator-table__name">
                  <div class="table__primary">{{call.client_name || call.external_id}}</div>
                  <div v-if="call.client_name && call.client_name !== call.external_id" class="table__secondary">{{call.external_id}}</div>
                </td>
                <td>{{call.result || '—'}}</td>
                <td class="table__num">{{formatDate(call.callback_on)}}</td>
                <td class="operator-table__actions">
                  <UiButton size="sm" variant="secondary" @click="$emit('open-client', call.client_id)">Карточка</UiButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="callsLoading" role="status">Загружаем звонки…</p>
        <p v-else-if="callsError" role="alert">{{callsError}}</p>
        <p v-else-if="!calls.length">Звонки за этот день отсутствуют.</p>
        <UiButton v-if="more" class="operator-calls__more" size="sm" variant="secondary" :disabled="callsLoading" @click="showCalls(selected,true)">Ещё звонки</UiButton>
      </section>
    </section>
  `,
};
