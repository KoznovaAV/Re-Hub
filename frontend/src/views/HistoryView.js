import { computed, defineComponent } from "vue";
import { clientMetrics, formatDate, reportPeriodOptions, selectReportPeriod, store } from "../mock/data.js";
import { badgeToneFor } from '../composables/debt-status.mjs';
import UiCard from "../components/UiCard.js";
import UiStat from "../components/UiStat.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiEmpty from "../components/UiEmpty.js";

import { snapshotSeries } from '../composables/period-summary.js';
import UiSelect from "../components/UiSelect.js";
import TablePager, { useTablePage } from '../components/TablePager.js';

export default defineComponent({
  name: "HistoryView",
  components: { UiSelect, TablePager, UiCard, UiStat, UiBadge, UiButton, UiEmpty },
  props: { clients: { type: Array, required: true } },
  emits: ["open-client", "navigate"],
  setup(props) {
    const period = computed({ get: () => store.reportPeriod, set: selectReportPeriod });
    const options = computed(reportPeriodOptions);
    const slices = computed(() => snapshotSeries(props.clients, period.value, store.snapshots));
    const latest = computed(() => slices.value.at(-1) ?? null);
    const previous = computed(() => slices.value.at(-2) ?? null);
    const totalDelta = computed(() => latest.value?.delta ?? null);

    const changes = computed(() =>
      props.clients
        .map(client => ({ client, metrics: clientMetrics(client, period.value) }))
        .filter(({ metrics }) => metrics.delta != null && metrics.delta !== 0 &&
          metrics.previous?.date === previous.value?.date && metrics.last?.date === latest.value?.date)
        .sort((a, b) => Math.abs(b.metrics.delta) - Math.abs(a.metrics.delta)),
    );

    return { ...useTablePage(changes, [period]), store, period, options, slices, latest, previous, totalDelta, changes, formatDate, badgeToneFor };
  },
  template: `
    <div class="page">
      <div class="page__header">
        <div class="page__header-copy">
          <div class="row">
            <h1>История и аналитика</h1>
            <UiBadge v-if="!store.live" tone="info">Демонстрация</UiBadge>
          </div>
          <p class="page__subtitle">Загруженные срезы, динамика передачи документов и изменения по клиентам.</p>
        </div>
        <div class="head-actions">
          <UiSelect v-model="period" :options="options" label="Период документов" />
          <UiButton variant="secondary" @click="$emit('navigate', 'dashboard')">На главную</UiButton>
        </div>
      </div>

      <div class="grid grid--3 section">
        <UiStat label="Не передано сейчас" :value="latest ? latest.unsent : '—'" hint="По последнему срезу" tone="warning" />
        <UiStat
          label="Изменение к прошлому"
          :value="totalDelta == null ? '—' : (totalDelta > 0 ? '+' : '') + totalDelta"
          hint="По клиентам в обоих срезах"
          :tone="totalDelta > 0 ? 'danger' : totalDelta < 0 ? 'success' : ''"
        />
        <UiStat label="Клиентов с изменениями" :value="changes.length" hint="По клиентам в обоих срезах" tone="accent" />
      </div>

      <div class="section">
        <UiCard title="Сравнение срезов" subtitle="Два последних среза выбранного периода">
          <div v-if="latest && previous && latest.comparable" class="stack">
            <div class="compare">
              <div>
                <div class="compare__label">{{ formatDate(previous.date) }}</div>
                <div class="compare__value">{{ latest.before }}</div>
              </div>
              <div class="compare__arrow">→</div>
              <div>
                <div class="compare__label">{{ formatDate(latest.date) }}</div>
                <div class="compare__value">{{ latest.after }}</div>
              </div>
              <div class="compare__delta" :class="totalDelta < 0 ? 'change--good' : totalDelta > 0 ? 'change--bad' : ''">
                {{ totalDelta > 0 ? '+' : '' }}{{ totalDelta }}
              </div>
            </div>
            <div class="kv">
              <div class="kv__key">Клиентов в обоих срезах</div><div class="kv__value">{{ latest.comparable }}</div>
              <div class="kv__key">Клиентов в последнем срезе</div><div class="kv__value">{{ latest.clients }}</div>
              <div class="kv__key">План документов</div><div class="kv__value">{{ latest.plan }}</div>
              <div class="kv__key">Доля долга</div><div class="kv__value">{{ latest.share == null ? '—' : latest.share + '%' }}</div>
              <div class="kv__key">Дата среза</div><div class="kv__value">{{ formatDate(latest.date) }}</div>
            </div>
          </div>
          <UiEmpty v-else icon="▤" title="Недостаточно данных"
            :text="previous ? 'В двух последних срезах нет общих клиентов.' : 'Нужны два среза за выбранный период.'" />
        </UiCard>
      </div>

      <UiCard class="section" title="Загруженные срезы" subtitle="За выбранный период">
        <div class="table-wrap">
          <table class="table table--wide table--compact">
            <thead>
              <tr><th>Период</th><th>Дата</th><th>Клиентов</th><th>План</th><th>Не передано</th><th>Доля долга</th><th>Изменение по общим клиентам</th></tr>
            </thead>
            <tbody>
              <tr v-if="!slices.length"><td colspan="7"><UiEmpty title="Срезов за выбранный период нет" /></td></tr>
              <tr v-for="item in slices" :key="item.code">
                <td class="table__primary">{{ item.label }}</td>
                <td>{{ formatDate(item.date) }}</td>
                <td class="table__num">{{ item.clients }}</td>
                <td class="table__num">{{ item.plan }}</td>
                <td class="table__num">{{ item.unsent }}</td>
                <td class="table__num">{{ item.share == null ? '—' : item.share + '%' }}</td>
                <td class="table__num">
                  <span v-if="item.delta == null" class="muted">—</span>
                  <span v-else :class="item.delta < 0 ? 'change--good' : item.delta > 0 ? 'change--bad' : ''">{{ item.delta > 0 ? '+' : '' }}{{ item.delta }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UiCard>

      <UiCard title="Изменения по клиентам" subtitle="Нажмите на клиента, чтобы открыть карточку">
        <div class="table-wrap">
          <table class="table table--wide table--compact">
            <thead>
              <tr><th>Клиент</th><th>Прошлый срез</th><th>Текущий срез</th><th>Изменение</th><th>Динамика</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="row in visible" :key="row.client.id" class="is-clickable" @click="$emit('open-client', row.client.id)">
                <td>
                  <div class="table__primary">{{ row.client.name }}</div>
                  <div class="table__secondary mono">{{ row.client.externalId }}</div>
                </td>
                <td class="table__num">{{ row.metrics.previous ? row.metrics.previous.unsent : '—' }}</td>
                <td class="table__num">{{ row.metrics.missing ? '—' : row.metrics.unsent }}</td>
                <td class="table__num">
                  <span :class="row.metrics.delta < 0 ? 'change--good' : row.metrics.delta > 0 ? 'change--bad' : ''">{{ row.metrics.delta > 0 ? '+' : '' }}{{ row.metrics.delta }}</span>
                </td>
                <td><UiBadge :tone="badgeToneFor(row.metrics.dynamics)">{{ row.metrics.dynamics }}</UiBadge></td>
                <td class="text-right"><UiButton size="sm" variant="secondary" @click.stop="$emit('open-client', row.client.id)">Открыть</UiButton></td>
              </tr>
              <tr v-if="!changes.length">
                <td colspan="6"><UiEmpty icon="▤" title="Нет данных для сравнения" text="Здесь появятся клиенты с изменениями между двумя последними срезами периода." /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <TablePager v-model:page="page" :pages="pages" :total="changes.length" :size="size"/>
      </UiCard>
    </div>
  `,
});
