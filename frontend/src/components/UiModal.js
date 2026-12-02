import { defineComponent, ref, watch, nextTick } from "vue";

export default defineComponent({
  name: "UiModal",
  props: {
    open: Boolean,
    title: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    size: { type: String, default: "md" },
  },
  emits: ["close"],
  setup(props,{emit}) {
    const dialog = ref(null);
    let previous;
    const controls = () => [...(dialog.value?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') ?? [])];
    watch(() => props.open, async open => {
      if(open) {
        previous = document.activeElement;
        await nextTick();
        controls()[0]?.focus();
      } else previous?.focus();
    });
    function key(event) {
      if(event.key === 'Escape') {event.stopPropagation(); emit('close'); return;}
      if(event.key !== 'Tab') return;
      const elements = controls();
      const last = elements.at(-1), first = elements[0];
      if(event.shiftKey && document.activeElement === first) {event.preventDefault(); last?.focus();}
      else if(!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
    }
    return {dialog,key};
  },
  template: `
    <Teleport to="body">
      <div v-if="open" class="modal-backdrop" @click.self="$emit('close')">
        <div :class="['modal', size === 'lg' ? 'modal--lg' : '']" ref="dialog" role="dialog" aria-modal="true" :aria-label="title" @keydown="key">
          <header class="modal__header">
            <div>
              <div class="modal__title">{{ title }}</div>
              <div v-if="subtitle" class="modal__subtitle">{{ subtitle }}</div>
            </div>
            <button type="button" class="btn btn--icon btn--ghost" aria-label="Закрыть" @click="$emit('close')">×</button>
          </header>
          <div class="modal__body"><slot /></div>
          <footer v-if="$slots.footer" class="modal__footer"><slot name="footer" /></footer>
        </div>
      </div>
    </Teleport>
  `,
});
