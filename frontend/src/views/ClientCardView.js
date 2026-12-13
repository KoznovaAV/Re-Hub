import { badgeToneFor } from '../composables/debt-status.mjs';
import { cycleTitle, workCycle } from '../composables/work-cycle.mjs';
import { fetchOperators } from '../composables/live-api.js';
import {callSummary} from "../composables/call-list.mjs";
import { computed, defineComponent, reactive, ref } from "vue";
import {
  store,
  TODAY,
  clientMetrics,
  formatDate,
  periodLabel,
  users,
  accountDetails,
} from "../mock/data.js";
import { addEvent, takeClient, takeOverClient, reassignClient, releaseClient, addClientAction, changeWorkCycle } from "../mock/api.js";
import { pushToast } from "../composables/useToast.js";
import UiCard from "../components/UiCard.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiEmpty from "../components/UiEmpty.js";
import UiInput from "../components/UiInput.js";
import UiSelect from "../components/UiSelect.js";
import UiModal from "../components/UiModal.js";
import LetterDialog from './LetterDialog.js';

const EVENT_ICONS = { call: "☎", email: "✉", comment: "✎", system: "⚙", slice: "▤", claim: "!" };

export default defineComponent({
  name: "ClientCardView",
  components: { UiCard, UiBadge, UiButton, UiEmpty, UiInput, UiSelect, UiModal, LetterDialog },
  props: {
    clientId: { type: String, required: true },
    clients: { type: Array, required: true },
    actor: { type: String, required: true },
  },
  emits: ["back", "open-client"],
  setup(props) {
    const client = computed(() => props.clients.find((item) => item.id === props.clientId) ?? null);
    const metrics = computed(() => (client.value ? clientMetrics(client.value,store.reportPeriod) : null));
    const isAdmin = computed(() => accountDetails(props.actor)?.role === "admin");
    const canAct = computed(() => Boolean(client.value && (!isAdmin.value && client.value.owner === props.actor)));
    const cycle = computed(() => client.value ? workCycle(client.value, store.reportPeriod) : {});
    const canManageCycle = computed(() => Boolean(client.value && (canAct.value || (isAdmin.value && cycle.value.completed)) &&
      client.value.active !== false && !client.value.inactive && !client.value.excluded && client.value.stage !== 'Закрыт'));
    const canCompleteCycle = computed(() => canAct.value && !metrics.value?.missing && metrics.value?.unsent === 0);
    const loading = reactive({});
    const callOpen = ref(false);
    const letterOpen = ref(false);
    const operatorName = computed(() => accountDetails(props.actor)?.name || '');
    const transferOpen = ref(false), actionOpen = ref(false), target = ref('');
    const transferBusy = ref(false);
    const operatorOptions = computed(() => Object.entries(store.session ? store.operatorDirectory : users)
      .filter(([id,user]) => id !== props.actor && user.role === 'operator' && user.status !== 'disabled')
      .map(([value,user]) => ({value,label:user.name})));
    async function openTransfer() {
      if (transferBusy.value) return;
      transferBusy.value = true;
      try {
        if (store.session) store.operatorDirectory = await fetchOperators();
        target.value = operatorOptions.value[0]?.value || '';
        transferOpen.value = true;
      } catch (error) {
        pushToast('Не удалось загрузить операторов', error.message, 'error');
      } finally {
        transferBusy.value = false;
      }
    }
    const actionForm=reactive({kind:'claim',sanction_type:'fine',number:'',date:TODAY,status:'Направлена',comment:''});
    const promiseOptions=[{value:'custom',label:'Своя дата'},{value:'month',label:'Конец текущего месяца'},{value:'next-month',label:'Конец следующего месяца'}];

    const form = reactive({ date:TODAY,promiseChoice:"custom", callbackOn: "", type: "call", result: "Дозвон", promise: "", comment: "" });
    const errors = reactive({ result: "", promise: "" });

    const lastCall=computed(()=>client.value?callSummary(client.value,store.reportPeriod):{status:"Не звонили",count:0,missed:0});
    const claims = computed(() => client.value?.claims ?? []);
    const sanctions = computed(() => client.value?.sanctions ?? []);

    const isCurrentAction = item => item.period_code === store.reportPeriod && item.cycle_key === (cycle.value.event?.id ?? 'initial');
    const currentClaim = computed(() => claims.value.find(isCurrentAction));
    const currentFollowup = computed(() => client.value?.claimFollowups?.find(isCurrentAction));
    const canRecordAction = computed(() => isAdmin.value && Boolean(store.reportPeriod) && !cycle.value.completed);
    const actionOptions = computed(() => [
      ...(currentClaim.value ? [] : [{value:'claim',label:'Претензия'}]),
      {value:'sanction',label:'Санкция'},
    ]);
    const sanctionOptions = [{value:'fine',label:'Штраф'},{value:'certificate_revocation',label:'Отзыв сертификатов'}];
    const sanctionLabel = type => sanctionOptions.find(item => item.value === type)?.label ?? 'Санкция';
    function openAction(followup = false) {
      Object.assign(actionForm, {kind:followup ? 'followup' : actionOptions.value[0].value,
        sanction_type:'fine',number:'',date:TODAY,status:'Направлена',comment:''});
      actionOpen.value = true;
    }

    const interactions = computed(() => (client.value?.events ?? []).filter(e=>["call","email","comment","claim"].includes(e.type) || (e.type === 'system' && cycleTitle(e.result))));
    const assignmentAudit = computed(() => (client.value?.events ?? [])
      .filter(event => event.type === 'system' &&
        (event.result?.startsWith('assignment_') || event.text.startsWith('Ответственный: ') ||
          ['Клиент взят в работу', 'Клиент переназначен', 'Добавлен в пул обзвона'].includes(event.text)))
      .map(event => {
        const legacy = /^Ответственный: ([0-9a-f-]{36}) -> ([0-9a-f-]{36})?$/i.exec(event.text);
        const name = id => accountDetails(id)?.name ?? (id ? 'Оператор' : 'Свободен');
        return { ...event, text: legacy ? 'Ответственный: ' + name(legacy[1]) + ' → ' + name(legacy[2]) : event.text };
      }));
    const hasImportant = computed(() => Boolean(client.value && (client.value.previousClaim ||
      (!cycle.value.completed && metrics.value?.overdue) || metrics.value?.missing || metrics.value?.inherited)));
    const timeline = computed(() => {
      if (!metrics.value) return [];
      let previousTotal = null;
      const items = metrics.value.history.map((item, index) => {
        if(index===0||metrics.value.history[index-1].period!==item.period)previousTotal=null;
 const total = item.total ?? previousTotal;
        const share = total > 0 ? Math.round((item.unsent / total) * 100) : null;
        const row = { ...item, total, share, inherited: item.inherited || item.total == null && previousTotal != null, current: !metrics.value.missing && item === metrics.value.last };
        previousTotal = total;
        return row;
      });
      if (metrics.value.missing) {
        items.push({
          period: store.reportPeriod,
          date: store.periodDates[store.reportPeriod] ?? null,
          total: null,
          unsent: null,
          share: null,
          missing: true,
          current: false,
        });
      }
      return items;
    });

    const resultOptions = [
      { value: "Дозвон", label: "Дозвон" },
      { value: "Обещание", label: "Обещание" },
      { value: "Отказ", label: "Отказ" },
      {value:"Перенос",label:"Перенос звонка"},
      {value:"Не тот администратор",label:"Не тот администратор"},
      { value: "Недозвон", label: "Недозвон" },
    ];
    const typeOptions = [
      { value: "call", label: "Звонок" },
      { value: "email", label: "Письмо" },
      { value: "comment", label: "Комментарий" },
    ];

    function openCall() {
      form.type = "call";
 form.date=TODAY;form.promiseChoice="custom";
      form.result = "Дозвон";
      form.promise = "";
      form.callbackOn = "";
      form.comment = "";
      errors.result = "";
      errors.promise = "";
      callOpen.value = true;
    }

    async function saveCall() {
      if(form.type==='call'&&form.result==='Обещание'&&form.promiseChoice!=='custom'){
       const [y,m]=form.date.split('-').map(Number);const end=new Date(Date.UTC(y,m+(form.promiseChoice==='next-month'?1:0),0));form.promise=end.toISOString().slice(0,10);
      }

      errors.result = form.type === "call" && !form.result ? "Укажите итог звонка." : "";
      if (form.type === "call" && form.result === "Перенос" && (!form.callbackOn || form.callbackOn < form.date)) { errors.promise = "Укажите дату повторного звонка не раньше сегодня."; return; }
      errors.promise = form.type === "call" && form.result === "Обещание" && !form.promise ? "Укажите дату обещания." : "";
      if (form.type === "call" && form.result === "Обещание" && form.promise && form.promise < form.date) errors.promise = "Дата обещания не может быть в прошлом.";
      if (errors.result || errors.promise) return;
      loading.call = true;
      const payload = {type:form.type,comment:form.comment,date:form.date};
      if(form.type === 'call') {
        payload.result=form.result;
        if(form.result === 'Обещание'){payload.promise=form.promise;payload.promiseLabel=promiseOptions.find(o=>o.value===form.promiseChoice)?.label;}
        if(form.result === 'Перенос')payload.callbackOn=form.callbackOn;
      }
      const result = await addEvent(client.value.id, payload, props.actor);
      loading.call = false;
      if (!result.ok) {
        pushToast("Не удалось сохранить", result.message, "error");
        return;
      }
      callOpen.value = false;
      pushToast("Событие добавлено", "Звонок и итог сохранены в истории клиента.");
    }

    async function take() {
      loading.take = true;
      const result = await takeClient(client.value.id, props.actor);
      loading.take = false;
      if (result.ok) pushToast("Клиент в работе", `${client.value.name} закреплён за ${result.ownerName}.`);
      else pushToast("Клиент недоступен", result.message, "error");
    }

    async function takeOver() {
      loading.takeOver = true;
      const result = await takeOverClient(client.value.id, props.actor);
      loading.takeOver = false;
      if (result.ok) pushToast("Клиент забран в работу", `${client.value.name}. Ответственный: ${result.ownerName}.`);
      else pushToast("Не удалось забрать", result.message, "error");
    }


    async function transfer(){const r=await reassignClient(client.value.id,props.actor,target.value);if(r.ok){transferOpen.value=false;pushToast('Клиент передан','Ответственный изменён');}else pushToast('Не удалось передать',r.message,'error');}
    async function release(){const r=await releaseClient(client.value.id,props.actor);if(r.ok)pushToast('Клиент освобождён','Освобождение записано в истории');else pushToast('Не удалось освободить',r.message,'error');}
    async function saveAction() {
      if (loading.action || !canRecordAction.value) return;
      loading.action = true;
      try {
        const payload = {...actionForm,period_code:store.reportPeriod,
          sanction_type:actionForm.kind === 'sanction' ? actionForm.sanction_type : ''};
        const result = await addClientAction(client.value.id, payload, props.actor);
        if (result.ok) {
          actionOpen.value = false;
          pushToast('Запись сохранена','Действие добавлено в историю клиента');
        } else pushToast('Не удалось сохранить',result.message,'error');
      } finally {
        loading.action = false;
      }
    }

    async function recordLetter(subject) {
      if (loading.letter || !canAct.value || cycle.value.completed) return;
      loading.letter = true;
      try {
        const result = await addEvent(client.value.id, { type:'email', date:TODAY, comment:subject }, props.actor);
        if (result.ok) {
          letterOpen.value = false;
          pushToast('Письмо отмечено отправленным', subject);
        } else pushToast('Не удалось сохранить письмо', result.message, 'error');
      } finally {
        loading.letter = false;
      }
    }

    async function updateCycle() {
      if (loading.cycle || !canManageCycle.value || (!cycle.value.completed && !canCompleteCycle.value)) return;
      const reopen = cycle.value.completed;
      const period = store.reportPeriod;
      loading.cycle = true;
      try {
        const result = await changeWorkCycle(client.value.id, period, reopen ? 'reopen' : 'complete', props.actor);
        if (result.ok) pushToast(reopen ? 'Обзвон возобновлён' : 'Обзвон завершён', periodLabel(period));
        else pushToast('Не удалось изменить состояние обзвона', result.message, 'error');
      } finally {
        loading.cycle = false;
      }
    }

    function plural(value, forms) {
      const tail = value % 100;
      const last = value % 10;
      if (last === 1 && tail !== 11) return forms[0];
      if ([2, 3, 4].includes(last) && ![12, 13, 14].includes(tail)) return forms[1];
      return forms[2];
    }

    function eventWord(count) {
      if (count % 10 === 1 && count % 100 !== 11) return "запись";
      if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) return "записи";
      return "записей";
    }



    return {
      client,
      metrics,lastCall,
      isAdmin,
      canAct,
      cycle, canManageCycle, canCompleteCycle, updateCycle, cycleTitle, store,
      loading,
      callOpen, transferOpen, actionOpen,target,operatorOptions,openTransfer,transferBusy,transfer,release,actionForm,saveAction,promiseOptions,
      letterOpen, operatorName, recordLetter,
      form,
      errors,
      claims,
      sanctions, currentClaim, currentFollowup, canRecordAction, actionOptions, sanctionOptions, sanctionLabel, openAction,
      timeline,
      resultOptions,
      typeOptions,
      openCall,
      saveCall,
      take,
      takeOver,
      badgeToneFor,
      eventWord,
      plural,
      formatDate,
      periodLabel,
      accountDetails,
      TODAY,
      EVENT_ICONS, interactions, assignmentAudit,
      hasImportant,
    };
  },
  template: `
    <div v-if="client" class="page client-page">
      <div class="page__header client-heading">
        <div>
          <button type="button" class="btn btn--ghost btn--sm" @click="$emit('back')">← Назад</button>
          <div class="row row--wrap page__title-row">
            <h1>{{ client.name }}</h1>
            <UiBadge v-if="cycle.completed" tone="success">Обзвон завершён</UiBadge>
            <UiBadge v-else :tone="client.stage === 'В работе' ? 'accent' : client.stage === 'Закрыт' ? 'neutral' : 'warning'">{{ client.stage }}</UiBadge>
            <UiBadge :tone="badgeToneFor(metrics.dynamics)">{{ metrics.dynamics }}</UiBadge>
            <UiBadge v-if="metrics.missing" tone="warning" dot>Нет в последнем срезе</UiBadge>
          </div>
          <p class="page__subtitle mono">КЦР {{ client.externalId }} · ИНН {{ client.inn }} · КПП {{ client.kpp }}</p>
        </div>
        <div class="row row--wrap">
          <UiButton v-if="canAct" variant="secondary" :loading="transferBusy" @click="openTransfer">Передать оператору</UiButton>
 <UiButton v-if="canAct" variant="secondary" @click="release">Освободить</UiButton>
 <UiButton v-if="canRecordAction" variant="secondary" @click="openAction()">{{ currentClaim ? 'Добавить санкцию' : 'Претензия / санкция' }}</UiButton>
 <UiButton v-if="metrics.free && !isAdmin" variant="secondary" :loading="loading.take" @click="take">Взять в работу</UiButton>
          <UiButton v-if="canAct && !cycle.completed && client.stage !== 'Закрыт'" variant="primary" @click="openCall">Зафиксировать взаимодействие</UiButton>
          <UiButton v-if="!canAct && !cycle.completed && metrics.owner && !isAdmin" variant="secondary" :loading="loading.takeOver" @click="takeOver">Забрать в работу</UiButton>
        </div>
      </div>

      <UiCard class="client-overview section">
        <div class="client-overview__grid">
          <section class="client-overview__block client-contact-card">
            <header class="client-overview__head">
              <h3>Связаться с клиентом</h3>
              <UiButton v-if="canAct && !cycle.completed && client.stage !== 'Закрыт'" size="sm" @click="letterOpen = true">Сформировать письмо</UiButton>
            </header>
            <div v-if="client.contact.details" class="client-overview__details">{{ client.contact.details }}</div>
            <div class="client-contact-grid">
              <div>
                <strong>Контактное лицо</strong>
                <p>{{ client.contact.name || 'Не указано' }}</p>
                <p><a v-if="client.contact.phone && client.contact.phone !== '—'" :href="'tel:' + client.contact.phone">{{ client.contact.phone }}</a><span v-else>Телефон не указан</span></p>
                <p><a v-if="client.contact.email && client.contact.email !== '—'" :href="'mailto:' + client.contact.email">{{ client.contact.email }}</a><span v-else>Почта не указана</span></p>
              </div>
              <div>
                <strong>Последний звонок</strong>
                <p>{{ lastCall.status }}</p>
                <p>Звонков: {{ lastCall.count }}. Недозвонов: {{ lastCall.missed }}.</p>
                <p v-if="lastCall.lastDate">Дата звонка: {{ formatDate(lastCall.lastDate) }}</p>
                <p v-if="lastCall.callbackOn">Перезвонить: {{ formatDate(lastCall.callbackOn) }}</p>
              </div>
            </div>
          </section>
          <section class="client-overview__block">
            <header class="client-overview__head"><h3>Работа с клиентом</h3></header>
            <div class="kv">
              <div class="kv__key">Ответственный</div><div class="kv__value">{{ metrics.ownerName }}</div>
              <div class="kv__key">Обзвон</div><div class="kv__value">
                <UiBadge v-if="cycle.completed" tone="success">Завершён</UiBadge>
                <span v-else>{{ client.stage }}</span>
              </div>
            </div>
            <div v-if="cycle.completed || cycle.newDebt || canManageCycle" class="client-cycle-controls">
              <p class="small muted">{{ periodLabel(store.reportPeriod) }}<template v-if="cycle.completed"> · {{ formatDate(cycle.event.date) }} · {{ cycle.event.author }}</template></p>
              <p v-if="cycle.newDebt" class="small">В новом срезе снова есть непереданные документы.</p>
              <p v-if="canManageCycle && !cycle.completed && !canCompleteCycle" class="small muted">Завершение доступно после среза с нулём непереданных документов.</p>
              <UiButton v-if="canManageCycle && (cycle.completed || canCompleteCycle)" size="sm" variant="secondary" :loading="loading.cycle" @click="updateCycle">
                {{ cycle.completed ? 'Возобновить обзвон' : 'Завершить обзвон за период' }}
              </UiButton>
            </div>
          </section>
          <section class="client-overview__block">
            <header class="client-overview__head">
              <h3>Претензии и санкции</h3>
              <span class="client-overview__subtitle">{{ claims.length + sanctions.length ? claims.length + ' ' + plural(claims.length, ['претензия', 'претензии', 'претензий']) + ' · ' + sanctions.length + ' ' + plural(sanctions.length, ['санкция', 'санкции', 'санкций']) : 'Нет записей' }}</span>
            </header>
            <div v-if="currentClaim" class="row row--wrap section">
              <UiBadge :tone="currentFollowup ? 'accent' : 'warning'">{{ currentFollowup ? 'Дальнейшая работа' : 'Претензионная работа' }} · {{ periodLabel(store.reportPeriod) }}</UiBadge>
              <UiButton v-if="canRecordAction && !currentFollowup" size="sm" variant="secondary" @click="openAction(true)">Начать дальнейшую работу</UiButton>
            </div>
            <div v-if="claims.length" class="stack stack--sm section">
              <div v-for="claim in claims" :key="claim.id" class="attention-item">
                <div>
                  <div class="table__primary">Претензия № {{ claim.number }}</div>
                  <div class="table__secondary">{{ formatDate(claim.date) }} · {{ claim.period_code ? periodLabel(claim.period_code) : 'Период не указан' }}<span v-if="claim.author_name"> · Внёс: {{ claim.author_name }}</span></div>
                  <p v-if="claim.reason" class="small">{{ claim.reason }}</p>
                </div>
                <UiBadge :tone="claim.status === 'Закрыта' ? 'success' : 'danger'">{{ claim.status }}</UiBadge>
              </div>
            </div>
            <div v-if="sanctions.length" class="stack stack--sm section">
              <div v-for="sanction in sanctions" :key="sanction.id" class="attention-item">
                <div>
                  <div class="table__primary">{{ sanctionLabel(sanction.sanction_type) }} № {{ sanction.number ?? sanction.type }}</div>
                  <div class="table__secondary">{{ formatDate(sanction.date) }} · {{ sanction.period_code ? periodLabel(sanction.period_code) : 'Период не указан' }}<span v-if="sanction.author_name"> · Внёс: {{ sanction.author_name }}</span></div>
                  <p v-if="sanction.comment || sanction.amount" class="small">{{ sanction.comment || sanction.amount }}</p>
                </div>
                <UiBadge :tone="sanction.status === 'Списана' ? 'success' : 'warning'">{{ sanction.status }}</UiBadge>
              </div>
            </div>
          </section>
        </div>
      </UiCard>
      <div v-if="metrics.missing" class="callout callout--warning section">
        <div class="callout__icon">!</div>
        <div>
          <div class="callout__title">Клиента нет в последнем срезе</div>
          <div>За выбранный период нет актуальных показателей. Проверьте прежние срезы в истории клиента.</div>
        </div>
      </div>

      <div v-if="!metrics.missing && metrics.inherited" class="callout callout--accent section">
        <div class="callout__icon">i</div>
        <div>
          <div class="callout__title">Всего документов унаследовано</div>
          <div>В последнем срезе нет поля «Всего». Использовано значение {{ metrics.total }} из предыдущего среза. Доля рассчитана как {{ metrics.share }}%.</div>
        </div>
      </div>

      <div v-if="client.cycle === 'repeat'" class="callout callout--info section">
        <div class="callout__icon">↻</div>
        <div>
          <div class="callout__title">Повторный цикл</div>
          <div>Предыдущий цикл закрыт. Прежний ответственный: {{ client.previousOwner ? accountDetails(client.previousOwner)?.name || 'Оператор' : '—' }}.</div>
        </div>
      </div>

      <div :class="['grid', hasImportant ? 'grid--sidebar' : '']">
        <div class="stack stack--lg">
          <UiCard title="События" :subtitle="interactions.length + ' ' + eventWord(interactions.length)">
            <template #actions>
              <UiButton v-if="canAct && !cycle.completed && client.stage !== 'Закрыт'" size="sm" variant="secondary" @click="openCall">Добавить</UiButton>
            </template>
            <div v-if="interactions.length">
              <div v-for="event in interactions" :key="event.id" class="event">
                <div class="event__icon">{{ EVENT_ICONS[event.type] || '•' }}</div>
                <div>
                  <div class="event__head">
                    <div class="event__title">{{ event.title }}</div>
                    <div class="event__date">{{ formatDate(event.date) }}</div>
                  </div>
                  <div class="event__text">{{ event.text }}</div>
                  <div v-if="event.period || ['call', 'email', 'comment'].includes(event.type)" class="event__text">{{ event.period ? periodLabel(event.period) : 'Период не указан' }}</div>
                  <div v-if="event.callbackOn">Перезвонить: {{ formatDate(event.callbackOn) }}</div>
                  <div v-if="event.promise" class="event__text">Обещание: {{ formatDate(event.promise) }} · {{ event.author }}</div>
                  <div v-else class="event__text">{{ event.author }}</div>
                </div>
              </div>
            </div>
            <UiEmpty v-else icon="☎" title="Событий пока нет" text="Первый звонок появится здесь." />
          </UiCard>
          <UiCard v-if="isAdmin && assignmentAudit.length" title="История назначений">
            <ul class="stack">
              <li v-for="event in assignmentAudit" :key="event.id">
                {{ formatDate(event.date) }} · {{ event.text }} · {{ event.author }}
              </li>
            </ul>
          </UiCard>
          <UiCard title="Документы выбранного периода" :subtitle="metrics.missing ? 'Нет наблюдения' : periodLabel(metrics.last.period)">
            <div class="kv"><div class="kv__key">Всего</div><div class="kv__value">{{ metrics.missing ? '—' : (metrics.total ?? '—') }}</div>
            <div class="kv__key">Не передано</div><div class="kv__value">{{ metrics.missing ? 'Нет среза' : metrics.unsent }}</div>
            <div class="kv__key">Доля долга</div><div class="kv__value">{{ metrics.missing || metrics.share == null ? '-' : metrics.share + '%' }}</div>
            <div class="kv__key">Срок передачи</div><div class="kv__value">{{ lastCall.promise ? formatDate(lastCall.promise) : 'Не указан' }}</div></div>
          </UiCard>

          <UiCard title="История срезов" subtitle="Данные и звонки прошлых циклов сохранены">
            <div class="timeline">
              <div
                v-for="item in timeline"
                :key="item.period + '-' + (item.date ?? 'missing')"
                :class="['timeline__item', item.current ? 'is-current' : '', item.missing ? 'is-missing' : '']"
              >
                <div class="timeline__dot"></div>
                <div class="timeline__line"></div>
                <div class="timeline__body">
                  <div class="timeline__head">
                    <div class="timeline__period">{{ periodLabel(item.period) }}<span v-if="item.date"> · {{ formatDate(item.date) }}</span></div>
                    <div class="row">
                      <UiBadge v-if="item.missing" tone="warning">Нет в срезе</UiBadge>
                      <UiBadge v-else-if="item.closed" tone="success">Цикл закрыт</UiBadge>
                      <UiBadge v-else-if="item.current" tone="accent">Текущий</UiBadge>
                      <span class="small muted">{{ formatDate(item.date) }}</span>
                    </div>
                  </div>
                  <div v-if="!item.missing" class="timeline__values">
                    <div class="timeline__value">Всего<strong>{{ item.total ?? '—' }}</strong></div>
                    <div class="timeline__value">Не передано<strong>{{ item.unsent }}</strong></div>
                    <div class="timeline__value">Доля<strong>{{ item.share == null ? '—' : item.share + '%' }}</strong></div>
                    <div v-if="item.inherited" class="timeline__value"><UiBadge tone="accent">Всего унаследовано</UiBadge></div>
                  </div>
                  <div v-else class="event__text">Последний известный срез сохранён. Клиент исключён из автоматического списка.</div>
                </div>
              </div>
            </div>
          </UiCard>


        </div>

        <div v-if="hasImportant" class="stack stack--lg">
          <UiCard v-if="client.previousClaim || (!cycle.completed && metrics.overdue) || metrics.missing || metrics.inherited" title="Что важно знать" soft>
            <div class="stack stack--sm small">
              <div v-if="client.previousClaim" class="callout callout--warning">
                <div class="callout__icon">!</div>
                <div><strong>Прошлая претензия.</strong> В прошлом цикле была претензия. Проверьте историю перед звонком.</div>
              </div>
              <div v-if="!cycle.completed && metrics.overdue" class="callout callout--danger">
                <div class="callout__icon">!</div>
                <div><strong>Наступила дата звонка.</strong> Проверьте перенос последнего звонка.</div>
              </div>
              <div v-if="metrics.missing" class="callout callout--warning">
                <div class="callout__icon">?</div>
                <div><strong>Нет в актуальном срезе.</strong> Количество непереданных документов неизвестно.</div>
              </div>
              <div v-if="!metrics.missing && metrics.inherited" class="callout callout--accent">
                <div class="callout__icon">i</div>
                <div><strong>Неполный срез.</strong> «Всего» взято из предыдущего среза того же периода, доля пересчитана.</div>
              </div>
            </div>
          </UiCard>
        </div>
      </div>

      <LetterDialog :open="letterOpen" :busy="loading.letter" :client="client" :period="store.reportPeriod" :author="operatorName" @close="letterOpen = false" @record="recordLetter" />
      <UiModal :open="callOpen" title="Зафиксировать событие" :subtitle="client.name" @close="callOpen = false">
        <UiInput v-if="form.type === 'call' && form.result === 'Перенос'" v-model="form.callbackOn" type="date" label="Дата повторного звонка" :error="errors.promise" />
        <div class="stack">
 <UiInput v-model="form.date" type="date" label="Дата события" :max="TODAY" required />
          <UiSelect v-model="form.type" :options="typeOptions" label="Тип события" />
          <template v-if="form.type === 'call'">
            <UiSelect v-model="form.result" :options="resultOptions" label="Итог звонка" required :error="errors.result" />
            <UiSelect v-if="form.result === 'Обещание'" v-model="form.promiseChoice" :options="promiseOptions" label="Срок передачи документов" />
 <UiInput v-if="form.result === 'Обещание' && form.promiseChoice === 'custom'" v-model="form.promise" type="date" label="Дата обещания" required :error="errors.promise" :min="form.date" />
          </template>
          <label class="field">
            <span class="field__label">Комментарий</span>
            <textarea v-model="form.comment" class="textarea" placeholder="Что обсудили, что обещал клиент"></textarea>
          </label>
        </div>
        <template #footer>
          <UiButton variant="secondary" @click="callOpen = false">Отмена</UiButton>
          <UiButton variant="primary" :loading="loading.call" @click="saveCall">Сохранить</UiButton>
        </template>
      </UiModal>

      <UiModal :open="transferOpen" title="Передать клиента" @close="transferOpen=false">
        <UiSelect v-if="operatorOptions.length" v-model="target" :options="operatorOptions" label="Ответственный оператор" />
        <p v-else>Нет доступных операторов для передачи.</p>
        <template #footer><UiButton variant="secondary" @click="transferOpen=false">Отмена</UiButton><UiButton :disabled="!target" @click="transfer">Передать</UiButton></template>
      </UiModal>
      <UiModal :open="actionOpen" :title="actionForm.kind === 'followup' ? 'Начать дальнейшую работу' : 'Претензия или санкция'" @close="actionOpen=false">
        <p class="small">Клиент: <strong>{{client.name}}</strong> · КЦР {{client.externalId}}</p>
        <p class="small">{{ periodLabel(store.reportPeriod) }}</p>
        <template v-if="actionForm.kind !== 'followup'">
          <UiSelect v-model="actionForm.kind" :options="actionOptions" label="Вид" />
          <UiSelect v-if="actionForm.kind === 'sanction'" v-model="actionForm.sanction_type" :options="sanctionOptions" label="Вид санкции" />
          <UiInput v-model="actionForm.number" label="Номер официального письма" required />
          <UiInput v-model="actionForm.status" label="Статус" required />
        </template>
        <UiInput v-model="actionForm.date" type="date" :label="actionForm.kind === 'followup' ? 'Дата перехода' : 'Дата официального письма'" required />
        <UiInput v-model="actionForm.comment" label="Комментарий" />
        <template #footer><UiButton variant="secondary" @click="actionOpen=false">Отмена</UiButton><UiButton :loading="loading.action" @click="saveAction">Сохранить запись</UiButton></template>
      </UiModal>




    </div>

    <div v-else class="page">
      <UiEmpty icon="⌕" title="Клиент не найден" text="Вернитесь к списку и выберите клиента.">
        <UiButton variant="secondary" @click="$emit('back')">К списку</UiButton>
      </UiEmpty>
    </div>
  `,
});
