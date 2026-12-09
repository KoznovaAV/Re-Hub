import { computed, ref, watch } from 'vue';
import { number } from '../composables/period-summary.js';
import { formatDate } from '../mock/data.js';

export default {
  props: { series: {type:Array, required:true}, period: String },
  setup(props) {
    const chosen = ref('');
    watch(() => [props.period,props.series], () => {
      chosen.value = props.series.find(row => row.code === props.period)?.code ?? props.series.at(-1)?.code ?? '';
    }, {immediate:true});
    const active = computed(() => props.series.find(row => row.code === chosen.value));
    const max = computed(() => Math.max(1,...props.series.map(row => row.unsent)));
    return { chosen, active, max, number, formatDate };
  },
  template:`<section class="period-chart">
    <header><span class="chart-overline">Документы</span><h2>Долг по периодам</h2></header>
    <template v-if="active"><div class="chart-readout" aria-live="polite"><strong>{{number(active.unsent)}}</strong>
    <span>не передано<br>{{active.label}} · {{formatDate(active.date)}}</span></div>
    <div class="chart-plot"><div class="plot-axis" aria-hidden="true"><span>{{number(max)}}</span><span>0</span></div><div class="period-bars" aria-label="Непереданные документы по периодам">
      <button v-for="row in series" :key="row.code" class="period-bar" :aria-pressed="chosen===row.code"
        :aria-label="row.label + ', не передано ' + row.unsent" @click="chosen=row.code" @focus="chosen=row.code">
        <span class="bar-track"><i :style="{height:(100*row.unsent/max)+'%'}"></i></span><span>{{row.label}}</span></button>
    </div></div></template><p v-else class="chart-empty">Пока нет срезов для сравнения.</p>
    </section>`,
};
