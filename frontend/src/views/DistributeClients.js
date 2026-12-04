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
      if (busy.value || !chosen.value.length) return;
      busy.value = true;
      error.value = '';
      try {
        const { data } = await request('/pool/distribute', {
          method: 'POST',
          body: { ids: props.ids, period: props.period, operator_ids: chosen.value, preview },
        });
        if (preview) plan.value = data;
        else emit('distributed', data.reduce((total, row) => total + row.count, 0));
      } catch (failure) {
        plan.value = null;
        error.value = failure.message;
      } finally {
        busy.value = false;
      }
    }

    return { chosen, plan, error, busy, available, distribute };
  },
  template: `
    <UiModal :open="open" title="Распределить клиентов" @close="!busy && $emit('close')">
      <p>Выбрано клиентов: {{ids.length}}. Отметьте операторов, которые работают сегодня.</p>
      <fieldset v-if="available.length" :disabled="busy" class="form-grid">
        <legend>Операторы на смене</legend>
        <label v-for="operator in available" :key="operator.id" class="row">
          <input type="checkbox" v-model="chosen" :value="operator.id"> {{operator.name}}
        </label>
      </fieldset>
      <p v-else>Нет активных операторов с постоянным паролем.</p>
      <ul v-if="plan" aria-label="Предпросмотр распределения">
        <li v-for="row in plan" :key="row.id">{{row.display_name}}: {{row.count}}</li>
      </ul>
      <p v-if="error" class="field__error" role="alert">{{error}}</p>
      <template #footer>
        <UiButton v-if="!plan" variant="primary" :disabled="!chosen.length || busy" @click="distribute(true)">Предпросмотр</UiButton>
        <UiButton v-else variant="primary" :disabled="busy" @click="distribute(false)">Подтвердить распределение</UiButton>
      </template>
    </UiModal>
  `,
};
