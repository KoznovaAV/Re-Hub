import { computed, ref } from 'vue';
import { number } from '../composables/period-summary.js';
const labels = ['Кандидаты на обзвон', 'Другие со срезом', 'Без среза'];
const colors = ['#9f91ec','#efa776','#87939f'];
export default {
  props: { counts: {type:Array,required:true} },
  setup(props) {
    const choice = ref(null);
    const total = computed(() => props.counts.reduce((sum,n) => sum+n,0));
    const segments = computed(() => {
      let start=0;
      return props.counts.map((count,i) => {
        const part = total.value ? 100*count/total.value : 0;
        const arc = {count,part,start,label:labels[i],color:colors[i]};
        start += part;
        return arc;
      });
    });
    function select(i) { choice.value = choice.value===i ? null : i; }
    return { total,segments,choice,select,number };
  },
  template:`<section class="coverage card"><div class="card__header"><div><h2>Клиенты в периоде</h2><p class="card__subtitle">По состоянию выбранного среза</p></div></div>
    <div class="coverage__body"><div class="dial"><svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="48" fill="none" stroke="var(--surface-3)" stroke-width="12"/>
      <circle v-for="(s,i) in segments" v-show="s.count" :key="s.label" cx="60" cy="60" r="48" fill="none" pathLength="100" stroke-width="12"
      :stroke="s.color" :opacity="choice==null || choice===i ? 1 : .24" :stroke-dasharray="Math.max(0,s.part-(s.part===100?0:0.8))+' 100'" :stroke-dashoffset="-s.start" transform="rotate(-90 60 60)"/></svg>
      <div aria-live="polite"><b>{{number(choice==null ? total : segments[choice].count)}}</b><small>{{choice==null ? 'всего' : 'в группе'}}</small></div></div>
      <div class="dial-legend"><button v-for="(s,i) in segments" :key="s.label" :aria-pressed="choice===i" @click="select(i)"><i :style="{background:s.color}"></i><span>{{s.label}}</span><b>{{number(s.count)}}</b></button></div>
    </div></section>`,
};
