import { computed } from 'vue';
import { users } from '../mock/data.js';
import ThemeButton from './ThemeButton.js';
import UiIcon from './UiIcon.js';
const titles = {dashboard:'Главная',clients:'Клиенты',work:'Работа с клиентами',import:'Импорт данных',history:'История и аналитика'};
export default {
  components: { ThemeButton, UiIcon },
  props: {busy:Boolean,view:String,clientName:String,actor:String,session:Boolean},
  emits: ['update:actor','logout','assist'],
  setup(props) { return { users, title:computed(() => props.view==='client' ? props.clientName || 'Карточка клиента' : titles[props.view]) }; },
  template:`<header class="topbar"><div class="topbar__crumbs"><UiIcon name="layers"/><span>Контур КЦР</span><i>/</i><strong>{{title}}</strong></div>
    <div class="topbar__right"><button class="assistant-trigger" :disabled="busy" @click="$emit('assist')"><UiIcon name="assistant"/>Ассистент</button>
    <ThemeButton/><div class="actor"><div class="actor__avatar">{{users[actor].short}}</div>
    <span v-if="session">{{users[actor].name}}</span><select v-else :value="actor" aria-label="Текущий пользователь" @change="$emit('update:actor',$event.target.value)"><option v-for="user in users" :key="user.id" :value="user.id">{{user.name}}</option></select>
    <button v-if="session" class="icon-button" aria-label="Выйти" title="Выйти" @click="$emit('logout')"><UiIcon name="logout"/></button></div></div></header>`,
};
