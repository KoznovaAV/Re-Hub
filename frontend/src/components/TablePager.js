import { computed, ref, watch } from 'vue';
import UiIcon from './UiIcon.js';

export function useTablePage(rows, resetOn) {
  const size = 50;
  const page = ref(1);
  const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / size)));
  watch(pages, n => { page.value = Math.min(page.value, n); }, {flush:'sync'});
  if (resetOn) watch(resetOn, () => { page.value = 1; });
  const first = computed(() => (page.value - 1) * size);
  return { page, pages, first, size, visible: computed(() => rows.value.slice(first.value, first.value + size)) };
}

export default {
  components:{UiIcon},
  props:{page:Number,pages:Number,total:Number,size:Number}, emits:['update:page'],
  template:`<nav v-if="pages>1" class="table-pager" aria-label="Страницы таблицы">
    <span aria-live="polite">{{(page-1)*size+1}}–{{Math.min(page*size,total)}} из {{total}}</span><div>
    <button class="icon-button" :disabled="page===1" aria-label="Предыдущая страница" @click="$emit('update:page',page-1)"><UiIcon name="prev"/></button>
    <span>{{page}} / {{pages}}</span><button class="icon-button" :disabled="page===pages" aria-label="Следующая страница" @click="$emit('update:page',page+1)"><UiIcon name="next"/></button></div></nav>`,
};
