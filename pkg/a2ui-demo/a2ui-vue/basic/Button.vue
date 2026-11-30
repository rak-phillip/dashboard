<script setup lang="ts">
import { computed } from 'vue';
import A2uiNode from '../A2uiNode';
import { childNodes } from '../node-props';

const props = withDefaults(defineProps<{
  child?: unknown;
  variant?: string;
  action?:() => void | Promise<void>;
  isValid?: boolean;
}>(), { isValid: undefined });

const nodes = computed(() => childNodes(props.child));
</script>

<template>
  <button
    type="button"
    class="a2ui-button"
    :class="`a2ui-button-${ variant ?? 'default' }`"
    :disabled="isValid === false"
    @click="action?.()"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </button>
</template>

<style lang="scss" scoped>
// Host pages may style bare `button` elements globally; set every property so
// the neutral rendering looks the same in any host.
.a2ui-button {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  min-height: 0;
  padding: 6px 12px;
  border: 1px solid currentColor;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1.4;
  cursor: pointer;

  &:hover:not(:disabled),
  &:focus-visible {
    background: color-mix(in srgb, currentColor 12%, transparent);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.a2ui-button-primary {
  border-width: 2px;
  font-weight: bold;
}

.a2ui-button-borderless {
  border-color: transparent;
}
</style>
