import { theme, toggleTheme } from '../composables/theme.js';
import UiIcon from './UiIcon.js';
export default {
  components: { UiIcon },
  setup() { return { theme, toggleTheme }; },
  template: '<button type="button" class="icon-button" :aria-label="theme === \'dark\' ? \'Светлая тема\' : \'Тёмная тема\'" :title="theme === \'dark\' ? \'Светлая тема\' : \'Тёмная тема\'" @click="toggleTheme"><UiIcon :name="theme === \'dark\' ? \'sun\' : \'moon\'"/></button>',
};
