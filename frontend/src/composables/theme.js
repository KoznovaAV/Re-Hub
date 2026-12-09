import { ref } from 'vue';

const root = document.documentElement;
const key = 'rehub-theme';
let initial = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const saved = localStorage.getItem(key);
  if (['light', 'dark'].includes(saved)) initial = saved;
} catch { /* Storage is optional. */ }
export const theme = ref(initial);
root.dataset.theme = initial;

export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark';
  root.dataset.theme = theme.value;
  try { localStorage.setItem(key, theme.value); } catch { /* Theme still applies. */ }
}
