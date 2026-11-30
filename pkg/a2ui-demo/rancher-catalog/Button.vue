<script setup lang="ts">
import { computed } from 'vue';
import { RcButton } from '@components/RcButton';
import type { ButtonVariant } from '@components/RcButton/types';
import { A2uiNode, childNodes } from '../a2ui-vue';

const props = withDefaults(defineProps<{
  child?: unknown;
  variant?: string;
  action?:() => void | Promise<void>;
  isValid?: boolean;
}>(), { isValid: undefined });

const VARIANTS: Record<string, ButtonVariant> = {
  primary:    'primary',
  default:    'secondary',
  borderless: 'link',
};

const nodes = computed(() => childNodes(props.child));
</script>

<template>
  <RcButton
    class="a2ui-rc-button"
    :variant="VARIANTS[variant ?? 'default'] ?? 'secondary'"
    :disabled="isValid === false"
    @click="action?.()"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </RcButton>
</template>

<style lang="scss" scoped>
.a2ui-rc-button {
  align-self: flex-start;
}
</style>
