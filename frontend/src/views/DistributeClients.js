import { computed, reactive, ref, watch } from 'vue';
import UiButton from '../components/UiButton.js';
import UiModal from '../components/UiModal.js';
import { request } from '../composables/live-api.js';

export default {
  components: { UiButton, UiModal },
  props: { open: Boolean, entries: Array, ids: Array, period: String },
  emits: ['close', 'distributed'],
  setup(props, { emit }) {
    const chosen = ref([]);
    const counts = reactive({});
    const error = ref('');
    const busy = ref(false);
    const available = computed(() => props.entries.filter(operator => operator.status === 'active'));
    const total = computed(() => chosen.value.reduce((sum, id) => sum + (Number(counts[id]) || 0), 0));
    const unassigned = computed(() => props.ids.length - total.value);
    const valid = computed(() => chosen.value.length > 0 && unassigned.value === 0 &&
      chosen.value.every(id => Number.isInteger(counts[id]) && counts[id] >= 0));

    function reset() {
      chosen.value = [];
      Object.keys(counts).forEach(id => delete counts[id]);
      available.value.forEach(operator => { counts[operator.id] = 0; });
      error.value = '';
    }

    watch(() => props.open, open => { if (open) reset(); });
    watch(available, list => {
      list.forEach(operator => { if (counts[operator.id] == null) counts[operator.id] = 0; });
    });
    watch(chosen, list => {
      Object.keys(counts).forEach(id => { if (!list.includes(id)) counts[id] = 0; });
      list.forEach(id => { if (counts[id] == null) counts[id] = 0; });
      error.value = '';
    });
    watch(counts, () => {
      available.value.forEach(operator => {
        if (Number(counts[operator.id]) > 0 && !chosen.value.includes(operator.id)) chosen.value.push(operator.id);
      });
    }, { deep: true });

    async function distribute(preview) {
      if (busy.value || !chosen.value.length || (!preview && !valid.value)) return;
      busy.value = true;
      error.value = '';
      try {
        const body = { ids: props.ids, period: props.period, operator_ids: chosen.value, preview };
        if (!preview) body.counts = chosen.value.map(id => Number(counts[id]));
        const { data } = await request('/pool/distribute', { method: 'POST', body });
        if (preview) {
          chosen.value.forEach(id => { counts[id] = 0; });
          (data || []).forEach(row => { if (row && row.id != null) counts[row.id] = Number(row.count) || 0; });
        } else {
          emit('distributed', props.ids.length);
        }
      } catch (failure) {
        error.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    return { chosen, counts, unassigned, valid, error, busy, available, distribute };
  },
  template: `
    <UiModal :open="open" title="Распределить клиентов" @close="!busy && $emit('close')">
      <div class="distribution-layout">
        <p>Выбрано клиентов: <strong>{{ids.length}}</strong></p>
        <div v-if="available.length" class="table-wrap">
          <table class="table distribution-table" aria-label="Распределение клиентов">
            <thead><tr><th>На смене</th><th>Оператор</th><th>Клиентов</th></tr></thead>
            <tbody><tr v-for="operator in available" :key="operator.id">
              <td><input type="checkbox" v-model="chosen" :value="operator.id" :aria-label="operator.name" :disabled="busy"></td>
              <td>{{operator.name}}</td>
              <td>
                <input type="number" class="input distribution-count"
                  v-model.number="counts[operator.id]" min="0" :max="ids.length" step="1"
                  :aria-label="'Клиентов: ' + operator.name" :disabled="busy">
              </td>
            </tr></tbody>
          </table>
        </div>
        <p v-else>Нет активных операторов с постоянным паролем.</p>
        <p v-if="chosen.length" class="small" :class="{ 'field__error': !valid }" aria-live="polite">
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
