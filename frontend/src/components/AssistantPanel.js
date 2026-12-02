import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { store } from '../mock/data.js';
import { answer, suggestions } from '../composables/assistant.js';
import UiIcon from './UiIcon.js';

export default {
  components:{UiIcon}, props:{actor:String}, emits:['close','open-client'],
  setup(props,{emit}) {
    const draft=ref(''), question=ref(''), input=ref(null);
    const previous=document.activeElement;
    const result=computed(() => question.value ? answer(question.value,store.clients,props.actor,store.reportPeriod,store.periodDates[store.reportPeriod]) : null);
    function ask(value) { if(value.trim()) { question.value=value.trim(); draft.value=''; } }
    function key(event) { if(event.key==='Escape') emit('close'); }
    onMounted(() => { input.value.focus(); window.addEventListener('keydown',key); });
    onBeforeUnmount(() => { window.removeEventListener('keydown',key); previous?.focus?.(); });
    return {draft,question,input,result,ask,suggestions};
  },
  template:`<aside class="assistant-pane" aria-label="ИИ-ассистент"><header><span class="assistant-emblem"><UiIcon name="assistant"/></span><div><h2>Ассистент Re:Hub</h2><small>По данным вашего рабочего пространства</small></div><button class="icon-button" aria-label="Закрыть ассистента" @click="$emit('close')"><UiIcon name="close"/></button></header>
    <div class="assistant-body"><h3>Вопросы по текущему периоду</h3><div class="ask-list"><button v-for="q in suggestions(actor)" :key="q" @click="ask(q)">{{q}}?</button></div>
    <div v-if="result" class="answer" aria-live="polite"><small>Ваш вопрос</small><p>{{question}}</p><strong>{{result.text}}</strong><small v-if="result.source">{{result.source}} · доступные вам клиенты</small>
    <ul v-if="result.clients.length"><li v-for="c in result.clients" :key="c.id"><button @click="$emit('open-client',c.id)">{{c.name}}</button></li></ul></div></div>
    <form class="assistant-form" @submit.prevent="ask(draft)"><label class="field"><span>Ваш вопрос</span><input ref="input" v-model="draft" maxlength="240" class="input" placeholder="Например, кто без среза?"></label><button class="btn btn--primary" :disabled="!draft.trim()">Спросить</button></form></aside>`,
};
