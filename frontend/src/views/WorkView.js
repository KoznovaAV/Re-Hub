import TablePager, { useTablePage } from '../components/TablePager.js';
import UiIcon from '../components/UiIcon.js';
import { callSummary } from "../composables/call-list.mjs";
import { computed, defineComponent, reactive, ref } from "vue";
import { clientMetrics, formatDate, store, periodLabel, accountDetails } from "../mock/data.js";
import { takeClient, takeOverClient } from "../mock/api.js";
import { pushToast } from "../composables/useToast.js";
import UiCard from "../components/UiCard.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiEmpty from "../components/UiEmpty.js";
import UiTabs from "../components/UiTabs.js";

export default defineComponent({
  name: "WorkView",
  components: { TablePager, UiIcon, UiCard, UiBadge, UiButton, UiEmpty, UiTabs },
  props: {
    clients: { type: Array, required: true },
    actor: { type: String, required: true },
  },
  emits: ["open-client"],
  setup(props) {
    const tab = ref(accountDetails(props.actor)?.role === "admin" ? "work" : "mine");
    const loading = reactive({});
    const isAdmin = computed(() => accountDetails(props.actor)?.role === "admin");
    const tabs = [
      {value:"mine",label:"Мои клиенты"},
      { value: "work", label: "В работе" },
      { value: "free", label: "Свободные" },
    ];

    const rows = computed(() => props.clients.map((client) => ({ client, metrics: clientMetrics(client,store.reportPeriod) })));
    const workRows = computed(() => rows.value.filter(({ client }) => Boolean(client.owner) && (tab.value !== "mine" || client.owner === props.actor)));
    const freeRows = computed(() => rows.value.filter(({ client, metrics }) => metrics.free && client.pool));
    const search = ref('');
    const current = computed(() => {
      const queue = tab.value === 'free' ? freeRows.value : workRows.value;
      const query = search.value.trim().toLowerCase();
      return query ? queue.filter(({client}) => [client.name,client.externalId,client.inn].some(value => String(value ?? '').toLowerCase().includes(query))) : queue;
    });

    function lastInteraction(client) {
      return client.events[0]?.date ?? null;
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
      tabs:computed(() => isAdmin.value ? tabs.filter(item => item.value !== "mine") : tabs),
      loading,
      isAdmin,
      workRows,
      freeRows,
      ...useTablePage(current,[tab,search]), search, current, store, periodLabel,
      mineCount:computed(() => props.clients.filter(c => c.owner===props.actor).length),
      ownedCount:computed(() => props.clients.filter(c => c.owner).length),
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
          <p class="page__subtitle">{{ periodLabel(store.reportPeriod) }} · {{isAdmin ? "Очереди операторов" : "Ваши клиенты и общий пул"}}</p>
        </div>

      </div>

      <div class="metrics-strip section work-metrics">
        <article class="metric"><span class="metric-icon lilac"><UiIcon name="work"/></span><span>{{isAdmin ? 'Закреплено за операторами' : 'Закреплено за вами'}}</span><b>{{isAdmin ? ownedCount : mineCount}}</b></article>
        <article class="metric"><span class="metric-icon amber"><UiIcon name="inbox"/></span><span>Свободно в пуле</span><b>{{freeRows.length}}</b></article>
        <article class="metric"><span class="metric-icon slate"><UiIcon name="clients"/></span><span>Доступно клиентов</span><b>{{clients.length}}</b></article>
      </div>
      <div class="queue-tabs"><UiTabs v-model="tab" :tabs="tabs"/>
        <input v-model="search" class="input queue-search" type="search" aria-label="Поиск в очереди" placeholder="Название, ИНН или код КЦР"/>
      </div>
      <p v-if="search" class="slice-line" aria-live="polite">Найдено: {{current.length}}</p>
      <div v-if="tab !== 'free'" class="card">
        <div class="table-wrap">
          <table class="table table--wide table--compact">
            <thead>
              <tr>
                <th>Клиент</th>
                <th>Ответственный</th>
                <th>Последнее взаимодействие</th>
                <th>Результат звонка</th>
                <th>Обещанный срок</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visible" :key="row.client.id" class="is-clickable" @click="$emit('open-client', row.client.id)">
                <td>
                  <div class="table__primary">{{ row.client.name }}</div>
                  <div class="table__secondary mono">{{ row.client.externalId }} · {{row.metrics.missing ? 'Нет среза' : row.metrics.unsent + ' / ' + (row.metrics.total ?? '—')}}</div>
                </td>
                <td>{{ row.metrics.ownerName }}</td>
                <td>{{ lastInteraction(row.client) ? formatDate(lastInteraction(row.client)) : '—' }}</td>
                <td>{{ lastCall(row.client) }}</td>
                <td class="table__num">
                  {{ row.client.promise ? formatDate(row.client.promise) : '—' }}
                  <div v-if="callSummary(row.client).callbackOn">Перезвонить: {{ formatDate(callSummary(row.client).callbackOn) }}</div>
                </td>
                <td><UiBadge :tone="row.client.stage === 'В работе' ? 'accent' : 'warning'">{{ row.client.stage }}</UiBadge></td>
                <td class="text-right">
                  <UiButton v-if="isAdmin" size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton>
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
                <td colspan="7"><UiEmpty icon="▤" :title="search ? 'Совпадений нет' : 'Нет клиентов в работе'"  :text="search ? 'Измените запрос в поиске.' : isAdmin ? 'Здесь появятся закреплённые за операторами клиенты.' : 'Откройте вкладку «Свободные», чтобы взять клиента.'" /></td>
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
