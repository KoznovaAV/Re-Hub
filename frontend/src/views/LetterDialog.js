import { ref, watch } from 'vue';
import { draftLetter, letterTemplates } from '../composables/letter-templates.mjs';
import { formatDate, periodLabel } from '../mock/data.js';
import UiButton from '../components/UiButton.js';
import UiModal from '../components/UiModal.js';
import UiSelect from '../components/UiSelect.js';

export default {
  components: { UiButton, UiModal, UiSelect },
  props: { open: Boolean, busy: Boolean, client: Object, period: String, author: String },
  emits: ['close', 'record'],
  setup(props) {
    const template = ref('');
    const subject = ref('');
    const body = ref('');
    const feedback = ref('');
    const subjectField = ref(null);
    const bodyField = ref(null);

    watch(() => props.open, open => {
      if (open) {
        const lastResult = props.client.events.find(event => event.type === 'call' && event.period === props.period)?.result;
        template.value = lastResult === 'Недозвон' ? 'missed' : ['Дозвон', 'Обещание'].includes(lastResult) ? 'followup' : 'agenda';
      }
    });
    watch([() => props.open, template], ([open]) => {
      if (!open) return;
      const name = props.client.contact.name?.trim();
      const draft = draftLetter(template.value || 'agenda', {
        client: props.client, period: props.period, periodLabel: periodLabel(props.period), formatDate,
        author: props.author, contact: name && !['—', 'Не указан', 'Не указано'].includes(name) ? name : '',
      });
      subject.value = draft.subject;
      body.value = draft.body;
      feedback.value = '';
    });

    async function copy(field, label) {
      try {
        await navigator.clipboard.writeText(field.value);
        feedback.value = `${label} скопирован${label === 'Тема' ? 'а' : ''}.`;
      } catch {
        field.focus();
        field.select();
        feedback.value = 'Текст выделен. Нажмите Ctrl+C или ⌘C.';
      }
    }

    return { template, letterTemplates, subject, body, feedback, subjectField, bodyField, copy, periodLabel };
  },
  template: `
    <UiModal :open="open" size="lg" title="Сформировать письмо" :subtitle="client.name + ' · ' + periodLabel(period)" @close="!busy && $emit('close')">
      <div class="stack letter-form">
        <UiSelect v-model="template" :options="letterTemplates" label="Шаблон" />
        <p class="small muted">Скопируйте тему и текст, затем отправьте письмо через рабочую почту.</p>
        <div class="letter-field">
          <label for="letter-subject" class="field__label">Тема письма</label>
          <UiButton size="sm" :disabled="!subject.trim()" @click="copy(subjectField, 'Тема')">Копировать тему</UiButton>
          <input id="letter-subject" ref="subjectField" v-model="subject" class="input" type="text" maxlength="400">
        </div>
        <div class="letter-field">
          <label for="letter-body" class="field__label">Текст письма</label>
          <UiButton size="sm" :disabled="!body.trim()" @click="copy(bodyField, 'Текст')">Копировать текст</UiButton>
          <textarea id="letter-body" ref="bodyField" v-model="body" class="textarea" rows="12"></textarea>
        </div>
        <p class="small muted letter-feedback" role="status">{{ feedback }}</p>
      </div>
      <template #footer>
        <UiButton :disabled="busy" @click="$emit('close')">Закрыть</UiButton>
        <UiButton variant="primary" :loading="busy" :disabled="!subject.trim()" @click="$emit('record', subject.trim())">Отметить отправленным</UiButton>
      </template>
    </UiModal>
  `,
};
