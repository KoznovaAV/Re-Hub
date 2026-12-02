import { computed, ref } from 'vue';
import { store } from '../mock/data.js';
import BrandMark from './BrandMark.js';
import UiIcon from './UiIcon.js';

const links = [
  ['dashboard', 'Главная'], ['clients', 'Клиенты'], ['work', 'Работа с клиентами'],
  ['history', 'История и аналитика'], ['import', 'Импорт данных'],
];
export default {
  components: { BrandMark, UiIcon },
  props: { busy:Boolean, view: String, actor: String, clientCount: Number },
  emits: ['navigate', 'assist'],
  setup(props,{emit}) {
    const menuOpen=ref(false);
    function navigate(id) {menuOpen.value=false; emit('navigate',id);}
    return { menuOpen, navigate, store, items: computed(() => links.filter(([id]) => props.actor === 'admin' || id === 'work')) };
  },
  template: `
    <aside class="sidebar">
      <div class="brand"><BrandMark /><button class="mobile-menu" aria-controls="primary-nav" :aria-expanded="menuOpen" @click="menuOpen=!menuOpen"><UiIcon :name="menuOpen ? 'close' : 'list'"/>Разделы</button></div>
      <div class="sidebar__label">Рабочее пространство</div>
      <nav id="primary-nav" class="sidebar__nav" :class="{'menu-open':menuOpen}" aria-label="Основная навигация">
        <button v-for="[id, label] in items" :key="id" class="nav-item" :class="{'is-active':view===id}"
          :aria-current="view === id ? 'page' : null" @click="navigate(id)">
          <UiIcon :name="id"/><span>{{ label }}</span><span v-if="id==='clients'" class="nav-item__count">{{ clientCount }}</span>
        </button>
      </nav>
      <div class="side-tools"><button class="nav-item" :disabled="busy" @click="$emit('assist')"><UiIcon name="assistant"/>Ассистент</button></div>
      <div class="sidebar__footer"><span class="workspace-symbol">К</span><div><strong>Контур КЦР</strong><small>{{store.live ? 'Рабочее пространство' : 'Демонстрационный режим'}}</small></div></div>
    </aside>`,
};
