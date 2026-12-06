import { computed, ref, watch } from 'vue';
import UiButton from '../components/UiButton.js';
import UiModal from '../components/UiModal.js';
import { request } from '../composables/live-api.js';

export default {
  components: { UiButton, UiModal },
  props: { open: Boolean, entries: Array, ids: Array, period: String },
  emits: ['close', 'distributed'],
  setup(props, { emit }) {
    const chosen = ref([]);
    const plan = ref(null);
    const error = ref('');
    const busy = ref(false);
    const available = computed(() => props.entries.filter(operator => operator.status === 'active'));
    const unassigned = computed(() => props.ids.length - (plan.value ?? []).reduce((total, row) => total + Number(row.count || 0), 0));
    const valid = computed(() => plan.value && unassigned.value === 0 &&
      plan.value.every(({ count }) => Number.isInteger(count) && count >= 0));
    const plannedRow = id => plan.value?.find(row => row.id === id);

    watch(() => props.open, () => {
      chosen.value = [];
      plan.value = null;
      error.value = '';
    });
    watch(chosen, () => {
      plan.value = null;
      error.value = '';
    });

    async function distribute(preview) {
      if (busy.value || !chosen.value.length || (!preview && !valid.value)) return;
      busy.value = true;
      error.value = '';
      try {
        const { data } = await request('/pool/distribute', {
          method: 'POST',
          body: {
            ids: props.ids, period: props.period, operator_ids: chosen.value, preview,
            counts: preview ? undefined : chosen.value.map(id => plannedRow(id).count),
          },
        });
        if (preview) plan.value = data;
        else emit('distributed', props.ids.length);
      } catch (failure) {
        error.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    return { chosen, plan, plannedRow, unassigned, valid, error, busy, available, distribute };
  },
  template: `
    <UiModal :open="open" title="Распределить клиентов" @close="!busy && $emit('close')">
      <div class="distribution-layout">
        <p>Выбрано клиентов: <strong>{{ids.length}}</strong></p>
        <div v-if="available.length" class="table-wrap">
          <table class="table distribution-table" aria-label="Предпросмотр распределения">
            <thead><tr><th>На смене</th><th>Оператор</th><th>Клиентов</th></tr></thead>
            <tbody><tr v-for="operator in available" :key="operator.id">
              <td><input type="checkbox" v-model="chosen" :value="operator.id" :aria-label="operator.name" :disabled="busy"></td>
              <td>{{operator.name}}</td>
              <td>
                <input v-if="plannedRow(operator.id)" type="number" class="input distribution-count"
                  v-model.number="plannedRow(operator.id).count" min="0" :max="ids.length" step="1"
                  :aria-label="'Клиентов: ' + operator.name" :disabled="busy">
                <span v-else class="muted">—</span>
              </td>
            </tr></tbody>
          </table>
        </div>
        <p v-else>Нет активных операторов с постоянным паролем.</p>
        <p v-if="plan" class="small" :class="{ 'field__error': !valid }" aria-live="polite">
          {{unassigned > 0 ? 'Осталось распределить: ' + unassigned
            : unassigned < 0 ? 'Назначено сверх выбранного: ' + -unassigned
            : valid ? 'Все выбранные клиенты распределены' : 'Укажите целые неотрицательные числа'}}
        </p>
        <p v-if="error" class="field__error" role="alert">{{error}}</p>
      </div>
      <template #footer>
        <UiButton variant="secondary" :disabled="!chosen.length || busy" @click="distribute(true)">Поровну</UiButton>
        <UiButton variant="primary" :disabled="!valid || busy" @click="distribute(false)">Подтвердить распределение</UiButton>
      </template>
    </UiModal>
  `,
};
