<script setup lang="ts">
import { computed } from 'vue';
import { RcSection } from '@components/RcSection';
import { A2uiNode, childNodes } from '../a2ui-vue';

const props = defineProps<{
  child?: unknown;
}>();

const nodes = computed(() => childNodes(props.child));
</script>

<template>
  <!-- No background: RcSection alternates it from the host's surrounding section, like the Section component. -->
  <RcSection
    type="secondary"
    mode="no-header"
    :expandable="false"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </RcSection>
</template>
