<script setup lang="ts">
import {
  computed, inject, provide, ref, watch
} from 'vue';
import { RcSection } from '@components/RcSection';
import { A2uiNode, childNodes } from '../a2ui-vue';
import { flexStyle } from '../a2ui-vue/basic/layout';

const NESTED_SECTION = 'a2ui-nested-section';

// Vue casts a missing Boolean prop to false; "expanded" left out must mean open.
const props = withDefaults(defineProps<{
  title?: string;
  type?: string;
  expandable?: boolean;
  expanded?: boolean;
  children?: unknown;
  weight?: number;
}>(), { expanded: undefined });

const nested = inject(NESTED_SECTION, false);

provide(NESTED_SECTION, true);

const nodes = computed(() => childNodes(props.children));
// Nested sections stay secondary so they keep RcSection's 16px padding and radius while
// RcSection alternates the background; primary has no padding and is only for top-level flush sections.
// A titled primary section has no padding around its header, so the title sits flush while nested
// sections are indented (C30); a title always gets the padded secondary panel.
const sectionType = computed(() => (!nested && props.type === 'primary' && !props.title ? 'primary' : 'secondary'));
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
