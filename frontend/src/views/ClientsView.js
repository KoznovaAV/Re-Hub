import DistributeClients from './DistributeClients.js';
import { reloadWorkspace } from '../composables/live-api.js';
import TablePager, { useTablePage } from '../components/TablePager.js';
import {clientTypeOptions,clientTypeText} from "../composables/client-types.mjs";
import { visibleSelection, csvCell } from "../composables/call-list.mjs";
import { computed, defineComponent, reactive, ref, watch } from "vue";
import { useClientFilters } from "../composables/useClientFilters.js";
import { addToPool, takeClient } from "../mock/api.js";
import { pushToast } from "../composables/useToast.js";
import { archiveGroups, formatDate, meterClass, periods,store,periodLabel, accountDetails } from "../mock/data.js";
import UiCard from "../components/UiCard.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiEmpty from "../components/UiEmpty.js";
import UiInput from "../components/UiInput.js";
import UiSelect from "../components/UiSelect.js";

export default defineComponent({
  name: "ClientsView",
  components: { DistributeClients, TablePager, UiCard, UiBadge, UiButton, UiEmpty, UiInput, UiSelect },
  props: {
    clients: { type: Array, required: true },
    actor: { type: String, required: true },
    archiveGroup: { type: String, default: "all" },
  },
  emits: ["open-client", "navigate", "update:archiveGroup"],
  setup(props, { emit }) {
    const archiveGroup = computed({
      get: () => props.archiveGroup,
      set: (value) => emit("update:archiveGroup", value),
    });
    const filters = useClientFilters(computed(() => props.clients), archiveGroup);
    const archiveOptions = [{ value: "all", label: "Все статусы документов" },
      ...archiveGroups.map(({ key, label }) => ({ value: key, label }))];

    function resetFilters() {
      filters.reset();
      archiveGroup.value = "all";
    }
    const selected = ref([]);
    const loading = reactive({});
    watch(filters.filtered, rows => { selected.value = visibleSelection(selected.value, rows); });
    const sliceDate=computed(()=>store.periodDates[filters.period.value]??props.clients.flatMap(c=>c.history).filter(h=>h.period===filters.period.value).map(h=>h.date).filter(Boolean).sort().at(-1)??null);
    const periodOptions = computed(() => periods.map(p => ({value:p.code,label:p.label})));
    const callOptions = [{value:"all",label:"Все звонки"},{value:"none",label:"Не звонили в периоде"},{value:"called",label:"Звонили в периоде"}];
    function exportList() {
      const rows = [["Код КЦР","Клиент","Период","Не передано","Звонков"],...filters.filtered.value.map(({client,metrics,calls}) => [client.externalId,client.name,filters.period.value,metrics.missing ? "Нет среза" : metrics.unsent,calls.count])];
      const url = URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.map(csvCell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
      const a=document.createElement("a");a.href=url;a.download="call-list.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    const isAdmin = computed(() => accountDetails(props.actor)?.role === "admin");

    const stageOptions = computed(() => [
      { value: "all", label: "Все этапы" },
      ...filters.stages.value.filter((item) => item !== "all").map((item) => ({ value: item, label: ({vip:"VIP",integrator:"Интегратор",tech_partner:"Техпартнёр",mpp:"МПП",newcomer:"Новичок",Ключевой:"VIP / Ключевой"})[item]??item })),
    ]);
    const tagOptions=[{value:"all",label:"Все типы"},...clientTypeOptions];
    const shareOptions = [
 {value:"5",label:"от 5%"},
 {value:"25",label:"от 25%"},
      { value: "0", label: "Любая доля" },
      { value: "10", label: "от 10%" },
      { value: "20", label: "от 20%" },
      { value: "30", label: "от 30%" },
      { value: "50", label: "от 50%" },
    ];
    const operatorEntries = computed(() => Object.values(store.operatorDirectory));
    const ownerOptions = computed(() => [
      { value: "all", label: "Все ответственные" },
      { value: "free", label: "Свободные" },
      { value: "mine", label: "Занятые" },
      ...operatorEntries.value.map(operator => ({ value: operator.id, label: operator.name })),
    ]);

    const allSelected = computed(() => filters.filtered.value.length > 0 && selected.value.length === filters.filtered.value.length);
    function toggleAll() {
      selected.value = allSelected.value ? [] : filters.filtered.value.map((row) => row.client.id);
    }
    function toggle(id) {
      selected.value = selected.value.includes(id) ? selected.value.filter((item) => item !== id) : [...selected.value, id];
    }

    async function take(row) {
      if (isAdmin.value) {
        pushToast("Действие недоступно", "Администратор не берёт клиентов в работу. Операторы распределяют клиентов самостоятельно.", "warning");
        return;
      }
      loading[row.client.id] = true;
      const result = await takeClient(row.client.id, props.actor);
      loading[row.client.id] = false;
      if (result.ok) pushToast("Клиент в работе", `${row.client.name} закреплён за ${result.ownerName}.`);
      else pushToast("Клиент недоступен", result.message, "error");
    }

    const pooling = ref(false);
    async function pool() {
      if(pooling.value) return;
      pooling.value=true;
      const result = await addToPool(selected.value,props.actor);
      pooling.value=false;
      if (result.ok) {
        pushToast("Добавлено в пул", `${result.changed} клиентов доступны для обзвона.`);
        selected.value = [];
      }else pushToast("Не удалось добавить в пул",result.message,"error");
    }

    const distribution = ref(null);
    const canDistribute = computed(() => store.session && isAdmin.value);
    function openDistribution() {
      const byId = new Map(filters.filtered.value.map(({ client }) => [client.id, client.externalId]));
      const ids = selected.value.map(id => byId.get(id)).filter(Boolean);
      distribution.value = { ids, period: filters.period.value };
    }

    async function onDistributed(count) {
      distribution.value = null;
      selected.value = [];
      pushToast("Клиенты распределены", `Назначено клиентов: ${count}.`);
      try {
        await reloadWorkspace();
      } catch (error) {
        pushToast("Не удалось обновить список", error.message, "error");
      }
    }

    function badgeTone(row) {
      if (row.metrics.missing) return "warning";
      if (row.metrics.dynamics === "Уменьшается") return "success";
      if (row.metrics.dynamics === "Растёт") return "danger";
      if (row.metrics.dynamics === "Повторный") return "info";
      return "neutral";
    }

    return {
      ...filters,
      ...useTablePage(filters.filtered, filters.filtered),
      periodOptions, callOptions, exportList,sliceDate,periodLabel,clientTypeText,
      archiveGroup,
      archiveOptions,
      resetFilters,
      selected,
      loading,
      isAdmin,
      stageOptions,
      tagOptions,
      shareOptions,
      ownerOptions,
      allSelected,
      toggleAll,
      toggle,
      take,
      pool, pooling, distribution, canDistribute, operatorEntries, openDistribution, onDistributed,
      badgeTone,
      formatDate,
      meterClass,
    };
  },
  template: `
    <div class="page clients-page">
      <div class="page__header">
        <div class="page__header-copy">
          <h1>Клиенты</h1>
          <p class="page__subtitle">Отбор клиентов и подготовка списка для операторов.</p>
        </div>
        <div class="row">
          <UiButton variant="secondary" @click="resetFilters">Сбросить фильтры</UiButton>
          <UiButton v-if="isAdmin" variant="primary" @click="$emit('navigate', 'import')">Импорт</UiButton>
        </div>
      </div>

      <p class="slice-line" aria-live="polite"><strong>Период: {{ periodLabel(period) }}. Срез: {{ sliceDate ? formatDate(sliceDate) : 'нет загруженных данных' }}.</strong></p>
      <UiCard class="section">
        <div class="grid grid--4">
          <UiSelect v-model="period" :options="periodOptions" label="Период документов" />
          <label class="field"><span class="field__label">Не передано документов от</span><input v-model="minUnsent" class="input" type="number" min="0" step="1" /></label>
          <label class="field"><span class="field__label">Не передано документов до</span><input v-model="maxUnsent" class="input" type="number" min="0" step="1" placeholder="Без ограничения" /></label>
          <UiSelect v-model="callFilter" :options="callOptions" label="История обзвона" />
          <div class="search">

            <UiInput v-model="search" label="Поиск" placeholder="Название, ИНН или код КЦР" />
          </div>
          <UiSelect v-model="minShare" :options="shareOptions" label="Доля долга" />
          <UiSelect v-model="stage" :options="stageOptions" label="Этап обзвона" />
          <UiSelect v-model="tag" :options="tagOptions" label="Тип клиента" />
        </div>
        <p v-if="rangeError" class="field__error import-note" role="alert">{{ rangeError }}</p>
        <div class="row row--wrap row--between filters-actions">
          <div class="row row--wrap">
            <UiSelect v-model="archiveGroup" :options="archiveOptions" label="Статус документов" />
            <UiSelect v-model="owner" :options="ownerOptions" label="Ответственный" />
            <label class="row small muted">
              <input v-model="includeMissing" type="checkbox" />
              Показывать клиентов без наблюдения
            </label>
          </div>
          <div class="row">
            <label><input v-model="callListOnly" type="checkbox" /> Только кандидаты на обзвон</label>
            <UiButton size="sm" variant="secondary" :disabled="!filtered.length" @click="exportList">Выгрузить список CSV</UiButton>
            <span class="small muted">Найдено: {{ filtered.length }}</span>
            <UiButton size="sm" variant="secondary" :loading="pooling" :disabled="!selected.length" @click="pool">Добавить в пул ({{ selected.length }})</UiButton>
            <UiButton v-if="canDistribute" size="sm" variant="secondary" :disabled="!selected.length || pooling" @click="openDistribution">Распределить</UiButton>
          </div>
        </div>
      </UiCard>

      <DistributeClients :open="Boolean(distribution)" :entries="operatorEntries" :ids="distribution?.ids ?? []" :period="distribution?.period ?? ''" @close="distribution=null" @distributed="onDistributed" />

      <div class="card">
        <div class="table-wrap">
          <table class="table table--wide table--compact table--clients">
            <thead>
              <tr>
                <th>
                  <input type="checkbox" :checked="allSelected" aria-label="Выбрать всех" @change="toggleAll" />
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('code')">Код КЦР <span v-if="sortKey === 'code'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('name')">Клиент <span v-if="sortKey === 'name'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('plan')">План <span v-if="sortKey === 'plan'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('transferred')">Передано <span v-if="sortKey === 'transferred'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('percent')">% передачи <span v-if="sortKey === 'percent'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>
                  <button type="button" class="table__sort" @click="sortBy('delta')">Изменение <span v-if="sortKey === 'delta'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></button>
                </th>
                <th>Тип клиента</th>
                <th>Звонки в выбранном периоде</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visible" :key="row.client.id" class="is-clickable" @click="$emit('open-client', row.client.id)">
                <td @click.stop><input type="checkbox" :checked="selected.includes(row.client.id)" :aria-label="'Выбрать ' + row.client.name" @change="toggle(row.client.id)" /></td>
                <td class="mono">{{ row.client.externalId }}</td>
                <td>
                  <div class="table__primary">{{ row.client.name }}</div>
                  <div class="table__secondary">ИНН {{ row.client.inn }}</div>
                </td>
                <td class="table__num">{{ row.metrics.missing ? '—' : (row.metrics.total ?? '—') }}</td>
                <td class="table__num">
                  <div class="table__primary">{{ row.metrics.missing ? '—' : (row.metrics.transferred ?? '—') }}</div>
                  <div v-if="!row.metrics.missing" class="table__secondary">не передано {{ row.metrics.unsent }}</div>
                </td>
                <td class="table__num">
                  <div class="table__primary">{{ row.metrics.missing || row.metrics.transferredPercent == null ? '—' : row.metrics.transferredPercent + '%' }}</div>
                  <div v-if="!row.metrics.missing && row.metrics.transferredPercent != null" class="meter">
                    <div class="meter__fill" :class="meterClass(row.metrics.transferredPercent)"></div>
                  </div>
                </td>
                <td class="table__num">
                  <div v-if="row.metrics.delta != null" :class="row.metrics.delta < 0 ? 'change change--good' : row.metrics.delta > 0 ? 'change change--bad' : 'change'">
                    {{ row.metrics.delta > 0 ? '+' : '' }}{{ row.metrics.delta }}
                  </div>
                  <div v-else class="muted">—</div>
                  <UiBadge :tone="badgeTone(row)">{{ row.metrics.dynamics }}</UiBadge>
                </td>
                <td>{{ clientTypeText(row.client) }}</td>
                <td>{{ row.calls.status }}; звонков: {{ row.calls.count }}; недозвонов: {{ row.calls.missed }}</td>
                <td class="text-right">
                  <UiButton v-if="isAdmin" size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
                  <UiButton
                    v-else-if="!row.metrics.owner && row.client.stage !== 'Закрыт'"
                    size="sm"
                    :loading="loading[row.client.id]"
                    @click.stop="take(row)"
                  >Взять</UiButton>
                  <UiButton v-else-if="row.client.owner === actor" size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
                  <UiButton v-else size="sm" variant="secondary" @click.stop="take(row)">Занят</UiButton>
                </td>
              </tr>
              <tr v-if="!filtered.length">
                <td colspan="10">
                  <UiEmpty icon="⌕" title="Клиенты не найдены" text="Измените запрос или сбросьте фильтры.">
                    <UiButton size="sm" variant="secondary" @click="resetFilters">Сбросить фильтры</UiButton>
                  </UiEmpty>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <TablePager v-model:page="page" :pages="pages" :total="filtered.length" :size="size"/>
      </div>
    </div>
  `,
});
