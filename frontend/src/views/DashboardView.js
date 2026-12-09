import { computed } from 'vue';
import { store, periods, clientMetrics, periodLabel, formatDate } from '../mock/data.js';
import { eligibleForCall } from '../composables/call-list.mjs';
import { periodSeries, number } from '../composables/period-summary.js';
import UiIcon from '../components/UiIcon.js';
import UiSelect from '../components/UiSelect.js';
import PeriodChart from '../components/PeriodChart.js';
import CoverageChart from '../components/CoverageChart.js';

export default {
  components: {UiIcon, UiSelect, PeriodChart, CoverageChart},
  props:{clients:Array,actor:String}, emits:['navigate','open-client'],
  setup(props) {
    const period = computed({get:() => store.reportPeriod, set:value => {store.reportPeriod=value;}});
    const options = computed(() => periods.map(p => ({value:p.code,label:p.label})));
    const date = computed(() => store.periodDates[period.value]);
    const summary = computed(() => {
      let missing=0, unsent=0;
      const candidates=[];
      for (const client of props.clients) {
        const metrics=clientMetrics(client,period.value);
        if(metrics.missing) { missing++; continue; }
        unsent+=metrics.unsent;
        if(!client.owner && eligibleForCall(client,period.value,date.value)) candidates.push({client,unsent:metrics.unsent});
      }
      candidates.sort((a,b) => b.unsent-a.unsent || a.client.externalId.localeCompare(b.client.externalId));
      return {missing,unsent,candidates};
    });
    const series=computed(() => periodSeries(props.clients));
    return {period,options,date,summary,series,formatDate,periodLabel,number};
  },
  template:`<main class="page dashboard">
    <div class="page__header"><div><h1>Подготовить обзвон</h1><p class="page__subtitle">{{date ? 'Срез от ' + formatDate(date) : 'Нет загруженного среза'}} · {{periodLabel(period) || 'Период не выбран'}}</p></div>
      <div class="head-actions"><UiSelect v-model="period" :options="options" label="Период документов"/><button class="btn btn--primary" @click="$emit('navigate','clients')"><UiIcon name="list"/>Настроить список обзвона</button></div></div>
    <div class="metrics-strip section">
      <article class="metric"><span class="metric-icon lilac"><UiIcon name="work"/></span><span>Кандидатов на обзвон</span><b>{{number(summary.candidates.length)}}</b></article>
      <article class="metric"><span class="metric-icon amber"><UiIcon name="layers"/></span><span>Непереданных документов</span><b>{{number(summary.unsent)}}</b></article>
      <article class="metric"><span class="metric-icon slate"><UiIcon name="missing"/></span><span>Клиентов без среза</span><b>{{number(summary.missing)}}</b></article>
    </div>
    <div class="dashboard-charts section"><PeriodChart :series="series" :period="period"/><CoverageChart :key="period" :counts="[summary.candidates.length, clients.length-summary.candidates.length-summary.missing,summary.missing]"/></div>
    <section class="card preview-list"><header class="card__header"><div><h2>Кандидаты на обзвон</h2><p class="card__subtitle">До пяти клиентов с наибольшим числом непереданных документов</p></div><button class="btn btn--secondary btn--sm" @click="$emit('navigate','clients')">Все клиенты</button></header>
      <div v-if="summary.candidates.length" class="table-wrap"><table class="table"><thead><tr><th>Клиент</th><th>Код КЦР</th><th>Не передано</th></tr></thead><tbody>
      <tr v-for="row in summary.candidates.slice(0,5)" :key="row.client.id"><td><button class="client-link" @click="$emit('open-client',row.client.id)">{{row.client.name}}</button></td><td class="mono">{{row.client.externalId}}</td><td class="table__num">{{number(row.unsent)}}</td></tr></tbody></table></div>
      <p v-else class="quiet-empty">В этом периоде подходящих клиентов пока нет.</p></section>
    <div class="dashboard-links"><button @click="$emit('navigate','import')"><UiIcon name="import"/>Открыть импорт</button><button @click="$emit('navigate','work')"><UiIcon name="work"/>Открыть работу с клиентами</button><button @click="$emit('navigate','history')"><UiIcon name="history"/>Сравнить периоды</button></div>
    </main>`,
};
