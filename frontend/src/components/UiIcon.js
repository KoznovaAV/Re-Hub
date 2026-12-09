import { defineComponent } from 'vue';

const paths = {
  dashboard: 'M3 3h7v7H3z M14 3h7v4h-7z M14 11h7v10h-7z M3 14h7v7H3z',
  clients: 'M14 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14a4 4 0 0 1 4 4v2',
  operators: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2',
  work: 'M6 3h3l2 5-2 2c1 3 3 5 6 6l2-2 4 2v3c0 2-2 3-4 2C9 19 4 14 2.8 7 2.5 5 3 3 6 3z',
  import: 'M12 15V3m-5 5 5-5 5 5 M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  history: 'M4 3v17h17 M8 15v-3m5 3V7m5 8v-5',
  layers: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  missing: 'M6 3h8l4 4v5 M6 3v17h6 M13 3v5h5 M18 14v3m0 3v.1',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  close: 'm6 6 12 12M18 6 6 18', sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20 14A8 8 0 0 1 10 4 8.5 8.5 0 1 0 20 14z',
  logout: 'M9 4H4v16h5 M10 12h11m-4-4 4 4-4 4', next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7', inbox: 'M3 15 6 5h12l3 10v5H3z M3 15h5l2 3h4l2-3h5',
  list: 'M8 6h13M8 12h13M8 18h13 M3 6h.1M3 12h.1M3 18h.1',
};
export default defineComponent({
  props: { name: { type: String, required: true } },
  setup() { return { paths }; },
  template: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name]"/></svg>',
});
