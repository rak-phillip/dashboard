<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RcSection } from '@components/RcSection';
import { A2uiNode, childNodes } from '../a2ui-vue';
import { flexStyle } from '../a2ui-vue/basic/layout';

// Vue casts a missing Boolean prop to false; "expanded" left out must mean open.
const props = withDefaults(defineProps<{
  title?: string;
  type?: string;
  expandable?: boolean;
  expanded?: boolean;
  children?: unknown;
  weight?: number;
}>(), { expanded: undefined });

const nodes = computed(() => childNodes(props.children));
// The agent picks the visual weight; the background always comes from RcSection's own alternation.
const sectionType = computed(() => (props.type === 'primary' ? 'primary' : 'secondary'));
// RcSection only offers expand/collapse through its header.
const canExpand = computed(() => !!props.title && !!props.expandable);
const open = ref(props.expanded ?? true);

watch(() => props.expanded, (value) => {
  open.value = value ?? true;
});
</script>

<template>
  <RcSection
    v-model:expanded="open"
    :type="sectionType"
    :mode="title ? 'with-header' : 'no-header'"
    :title="title"
    :expandable="canExpand"
    class="a2ui-section"
    :style="flexStyle(undefined, undefined, weight)"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </RcSection>
</template>
