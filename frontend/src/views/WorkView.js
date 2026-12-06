import TablePager, { useTablePage } from '../components/TablePager.js';
import UiIcon from '../components/UiIcon.js';
import { nextWorkAction, workCycle } from "../composables/work-cycle.mjs";
import { callSummary } from "../composables/call-list.mjs";
import { computed, defineComponent, reactive, ref } from "vue";
import { clientMetrics, formatDate, store, periods, TODAY, accountDetails } from "../mock/data.js";
import { takeClient, takeOverClient } from "../mock/api.js";
import { pushToast } from "../composables/useToast.js";
import UiSelect from "../components/UiSelect.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiEmpty from "../components/UiEmpty.js";
import UiTabs from "../components/UiTabs.js";

export default defineComponent({
  name: "WorkView",
  components: { TablePager, UiIcon, UiSelect, UiBadge, UiButton, UiEmpty, UiTabs },
  props: {
    clients: { type: Array, required: true },
    actor: { type: String, required: true },
    tab: { type: String, default: "" },
  },
  emits: ["open-client", "update:tab"],
  setup(props, { emit }) {
    const loading = reactive({});
    const isAdmin = computed(() => accountDetails(props.actor)?.role === "admin");
    const tab = computed({ get: () => props.tab || (isAdmin.value ? "work" : "mine"), set: value => emit("update:tab", value) });
    const compactQueue = computed(() => ['due', 'completed'].includes(tab.value));
    const showOwner = computed(() => isAdmin.value || !compactQueue.value);
    const period = computed({ get: () => store.reportPeriod, set: value => { store.reportPeriod = value; } });
    const tabs = [
      {value:"mine",label:"Мои клиенты"},
      { value: "work", label: "В работе" },
      { value: "due", label: "Требует действия" },
      { value: "free", label: "Свободные" },
      { value: "completed", label: "Завершённые" },
    ];

    const rows = computed(() => props.clients.map(client => {
      const metrics = clientMetrics(client, period.value);
      const cycle = workCycle(client, period.value);
      return { client, metrics, cycle, next: nextWorkAction(client, period.value, metrics, cycle, TODAY) };
    }));
    const ownOrAdmin = ({ client }) => isAdmin.value || client.owner === props.actor;
    const workRows = computed(() => rows.value.filter(({ client, cycle }) => client.owner && !cycle.completed));
    const dueRows = computed(() => rows.value.filter(row => row.next && ownOrAdmin(row))
      .sort((a, b) => a.next.date.localeCompare(b.next.date) || a.client.name.localeCompare(b.client.name, 'ru')));
    const completedRows = computed(() => rows.value.filter(row => row.cycle.completed && ownOrAdmin(row)));
    const freeRows = computed(() => rows.value.filter(({ client, metrics }) => metrics.free && client.pool));
    const search = ref('');
    const current = computed(() => {
      const queues = { work: workRows.value, free: freeRows.value, due: dueRows.value, completed: completedRows.value };
      const queue = tab.value === 'mine' ? workRows.value.filter(ownOrAdmin) : queues[tab.value];
      const query = search.value.trim().toLowerCase();
      return query ? queue.filter(({client}) => [client.name,client.externalId,client.inn].some(value => String(value ?? '').toLowerCase().includes(query))) : queue;
    });

    function lastInteraction(client) {
      return client.events.find(event => ['call', 'email', 'comment'].includes(event.type))?.date ?? null;
    }

    function lastCall(client) {
      const c=callSummary(client);
      return `${c.status}; звонков: ${c.count}; недозвонов: ${c.missed}`;
    }

    async function take(row) {
      loading[row.client.id] = true;
      const result = await takeClient(row.client.id, props.actor);
      loading[row.client.id] = false;
      if (result.ok) pushToast("Клиент в работе", `${row.client.name}. Ответственный: ${result.ownerName}.`);
      else pushToast("Клиент недоступен", result.message, "error");
    }

    async function takeOver(row) {
      loading[row.client.id] = true;
      const result = await takeOverClient(row.client.id, props.actor);
      loading[row.client.id] = false;
      if (result.ok) pushToast("Клиент забран в работу", `${row.client.name}. Ответственный: ${result.ownerName}.`);
      else pushToast("Не удалось забрать", result.message, "error");
    }

    return {
      tab,
      compactQueue, showOwner,
      tabs:computed(() => isAdmin.value ? tabs.filter(item => item.value !== "mine") : tabs),
      loading,
      isAdmin,
      period, periodOptions:computed(() => periods.map(item => ({ value:item.code, label:item.label }))),
      freeRows,
      dueCount:computed(() => dueRows.value.length),
      ...useTablePage(current,[tab,search,period]), search, current,
      mineCount:computed(() => workRows.value.filter(ownOrAdmin).length),
      emptyTitle:computed(() => ({ due:'Нет действий на сегодня', completed:'Завершённых обзвонов за период нет' })[tab.value] ?? 'Нет клиентов в работе'),
      lastInteraction,
      lastCall,
      take,
      takeOver,
      formatDate, callSummary,
    };
  },
  template: `
    <main class="page work-page">
      <div class="page__header">
        <div class="page__header-copy">
          <h1>Работа с клиентами</h1>
          <p class="page__subtitle">{{isAdmin ? "Очереди операторов" : "Ваши клиенты и общий пул"}}</p>
        </div>
        <UiSelect v-model="period" :options="periodOptions" label="Период документов" />
      </div>

      <div class="metrics-strip section work-metrics">
        <article class="metric"><span class="metric-icon lilac"><UiIcon name="work"/></span><span>{{isAdmin ? 'В работе у операторов' : 'В работе у вас'}}</span><b>{{mineCount}}</b></article>
        <article class="metric"><span class="metric-icon amber"><UiIcon name="inbox"/></span><span>Свободно в пуле</span><b>{{freeRows.length}}</b></article>
        <article class="metric"><span class="metric-icon slate"><UiIcon name="clients"/></span><span>Требует действия</span><b>{{dueCount}}</b></article>
      </div>
      <div class="queue-tabs"><UiTabs v-model="tab" :tabs="tabs"/>
        <input v-model="search" class="input queue-search" type="search" aria-label="Поиск в очереди" placeholder="Название, ИНН или код КЦР"/>
      </div>
      <p v-if="search" class="slice-line" aria-live="polite">Найдено: {{current.length}}</p>
      <div v-if="tab !== 'free'" class="card">
        <div class="table-wrap">
          <table :class="['table table--compact', compactQueue ? 'work-summary-table' : 'table--wide']">
            <thead>
              <tr>
                <th>Клиент</th>
                <th v-if="showOwner">{{ compactQueue ? 'Оператор' : 'Ответственный' }}</th>
                <th v-if="tab === 'due'">Следующее действие</th>
                <th v-else-if="tab === 'completed'">Завершение</th>
                <template v-else>
                  <th>Последнее взаимодействие</th>
                  <th>Результат звонка</th>
                  <th>Обещанный срок</th>
                  <th>Статус</th>
                </template>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visible" :key="row.client.id" class="is-clickable" @click="$emit('open-client', row.client.id)">
                <td>
                  <div class="table__primary">{{ row.client.name }}</div>
                  <div class="table__secondary mono">{{ row.client.externalId }} · {{row.metrics.missing ? 'Нет среза' : row.metrics.unsent + ' / ' + (row.metrics.total ?? '—')}}</div>
                </td>
                <td v-if="showOwner">{{ row.metrics.ownerName }}</td>
                <td v-if="compactQueue">
                  <div class="table__primary">{{ row.next?.label || row.cycle.event.title }}</div>
                  <div class="table__secondary">{{ formatDate(row.next?.date || row.cycle.event.date) }}<template v-if="tab === 'completed'"> · {{ row.cycle.event.author }}</template></div>
                </td>
                <template v-else>
                  <td>{{ lastInteraction(row.client) ? formatDate(lastInteraction(row.client)) : '—' }}</td>
                  <td>{{ lastCall(row.client) }}</td>
                  <td class="table__num">
                    {{ row.client.promise ? formatDate(row.client.promise) : '—' }}
                    <div v-if="callSummary(row.client).callbackOn">Перезвонить: {{ formatDate(callSummary(row.client).callbackOn) }}</div>
                  </td>
                  <td><UiBadge :tone="row.client.stage === 'В работе' ? 'accent' : 'warning'">{{ row.client.stage }}</UiBadge></td>
                </template>
                <td class="text-right">
                  <UiButton v-if="isAdmin || tab === 'completed'" size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
                  <UiButton
                    v-else-if="row.client.owner !== actor"
                    size="sm"
                    variant="secondary"
                    :loading="loading[row.client.id]"
                    @click.stop="takeOver(row)"
                  >Забрать</UiButton>
                  <UiButton v-else size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
                </td>
              </tr>
              <tr v-if="!current.length">
                <td :colspan="compactQueue ? (showOwner ? 4 : 3) : 7"><UiEmpty icon="▤" :title="search ? 'Совпадений нет' : emptyTitle" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else class="card">
        <div class="table-wrap">
          <table class="table table--wide table--compact">
            <thead>
              <tr>
                <th>Клиент</th>
                <th>План</th>
                <th>Передано</th>
                <th>Доля долга</th>
                <th>Обещанный срок</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visible" :key="row.client.id" class="is-clickable" @click="$emit('open-client', row.client.id)">
                <td>
                  <div class="table__primary">{{ row.client.name }}</div>
                  <div class="table__secondary mono">{{ row.client.externalId }} · ИНН {{ row.client.inn }}</div>
                </td>
                <td class="table__num">{{ row.metrics.missing ? '—' : (row.metrics.total ?? '—') }}</td>
                <td class="table__num">{{ row.metrics.missing ? '—' : (row.metrics.transferred ?? '—') }}</td>
                <td class="table__num">{{ row.metrics.missing || row.metrics.share == null ? '—' : row.metrics.share + '%' }}</td>
                <td class="table__num">{{ row.client.promise ? formatDate(row.client.promise) : '—' }}</td>
                <td><UiBadge tone="warning">{{ row.client.stage }}</UiBadge></td>
                <td class="text-right">
                  <UiButton v-if="!isAdmin" size="sm" :loading="loading[row.client.id]" @click.stop="take(row)">Взять в работу</UiButton>
                  <UiButton v-else size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
                </td>
              </tr>
              <tr v-if="!current.length">
                <td colspan="7"><UiEmpty icon="✓" :title="search ? 'Совпадений нет' : 'Свободных клиентов нет'" :text="search ? 'Измените запрос в поиске.' : 'Здесь появятся доступные для обзвона клиенты.'" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <TablePager v-model:page="page" :pages="pages" :total="current.length" :size="size"/>
    </main>
  `,
});
