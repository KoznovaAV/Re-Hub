import { defineComponent } from "vue";

export default defineComponent({
  name: "UiTabs",
  props: {
    modelValue: { type: String, required: true },
    tabs: { type: Array, default: () => [] },
    group: { type: String, required: true },
    label: { type: String, required: true },
  },
  emits: ["update:modelValue"],
  setup(props, { emit }) {
    function onKeydown(event, index) {
      const count = props.tabs.length;
      const next = {
        ArrowLeft: (index + count - 1) % count,
        ArrowRight: (index + 1) % count,
        Home: 0,
        End: count - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const value = props.tabs[next].value;
      document.getElementById(props.group + '-tab-' + value)?.focus();
      emit('update:modelValue', value);
    }
    return { onKeydown };
  },
  template: `
    <div class="tabs" role="tablist" :aria-label="label">
      <button
        v-for="(tab, index) in tabs"
        :key="tab.value"
        type="button"
        role="tab"
        :id="group + '-tab-' + tab.value"
        :aria-selected="modelValue === tab.value"
        :aria-controls="group + '-panel'"
        :tabindex="modelValue === tab.value ? 0 : -1"
        @keydown="onKeydown($event, index)"
        :class="['tab', modelValue === tab.value ? 'is-active' : '']"
        @click="$emit('update:modelValue', tab.value)"
      >
        {{ tab.label }}
      </button>
    </div>
  `,
});
