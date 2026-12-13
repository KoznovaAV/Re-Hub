import { computed } from 'vue';
import UiButton from '../components/UiButton.js';

export default {
  components: { UiButton },
  props: { layout: Object, kind: String, periods: Array, saved: Boolean },
  emits: ['update:layout', 'save', 'load'],
  setup(props, { emit }) {
    const snapshot = computed(() => props.kind === 'slice');
    const fields = computed(() => snapshot.value
      ? [{ key:'externalId', label:'ID клиента *' }, { key:'total', label:'Всего документов' }, { key:'unsent', label:'Не передано *' }]
      : [{ key:'externalId', label:'ID клиента *' }, { key:'name', label:'Название' }, { key:'contact', label:'Контакты' },
          { key:'joinedOn', label:'Дата подключения' }, { key:'tags', label:'Теги' }, { key:'excluded', label:'Исключён из обзвона' }, { key:'inactive', label:'Недействующий' }]);
    const update = (key, value) => emit('update:layout', { ...props.layout, [key]: value });
    return { snapshot, fields, update };
  },
  template: `
    <div class="stack import-mapping">
      <div class="grid grid--2">
        <label class="field"><span class="field__label">Лист Excel *</span><input class="input" :value="layout.sheet" maxlength="31" @input="update('sheet', $event.target.value)"></label>
        <label class="field"><span class="field__label">Строка заголовков *</span><input class="input" type="number" min="1" max="100" :value="layout.headerRow" @input="update('headerRow', $event.target.value)"></label>
        <label class="field"><span class="field__label">Тип идентификатора *</span>
          <select class="select" :value="layout.keyMode" @change="update('keyMode', $event.target.value)">
            <option value="anonymous">Обезличенный ID (AAA00001)</option>
            <option value="kcr">Код КЦР (7 цифр)</option>
          </select>
        </label>
        <label v-if="snapshot" class="field"><span class="field__label">Отчётный период *</span>
          <select class="select" :value="layout.period" @change="update('period', $event.target.value)">
            <option value="">Выберите период</option>
            <option v-for="period in periods" :key="period.code" :value="period.code">{{ period.label }}</option>
          <option value="new">Новый период</option>
          </select>
        </label>
        <label v-if="snapshot && layout.period === 'new'" class="field"><span class="field__label">Код нового периода *</span><input class="input" :value="layout.newPeriod" placeholder="2026Q4 или Y2027" maxlength="6" @input="update('newPeriod', $event.target.value)"></label>
      </div>
      <p class="small muted">Укажите буквы колонок Excel, например A или AA.<template v-if="snapshot"> Для первого среза клиента укажите «Всего документов».</template></p>
      <div class="grid grid--3">
        <label v-for="(field, index) in fields" :key="field.key" class="field"><span class="field__label">{{ field.label }}</span><input class="input" :placeholder="['A','B','C'][index]" :value="layout[field.key]" maxlength="2" @input="update(field.key, $event.target.value)"></label>
      </div>
      <div class="row row--wrap">
        <UiButton size="sm" @click="$emit('save')">Сохранить формат</UiButton>
        <UiButton size="sm" :disabled="!saved" @click="$emit('load')">Загрузить сохранённый</UiButton>
        <span class="small muted">Один формат для каждой вкладки в этом браузере.</span>
      </div>
    </div>
  `,
};
