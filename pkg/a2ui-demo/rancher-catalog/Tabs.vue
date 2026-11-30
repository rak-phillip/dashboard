<script setup lang="ts">
import { computed } from 'vue';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
import { isComponentNode } from '@a2ui/web_core/resolution';
import { A2uiNode } from '../a2ui-vue';

const props = defineProps<{
  tabs?: { title?: string; child?: unknown }[];
}>();

// Components has no tabs; shell's Tabbed is Dashboard's look but carries URL-hash and
// extension-tab behavior, so both are turned off here (gap C22).
const items = computed(() => (props.tabs ?? []).map((tab, index) => ({
  name: `tab-${ index }`, title: String(tab.title ?? ''), node: isComponentNode(tab.child) ? tab.child : undefined
})));
</script>

<template>
  <Tabbed
    class="a2ui-rc-tabs"
    :use-hash="false"
    :show-extension-tabs="false"
    :default-tab="items[0]?.name"
  >
    <Tab
      v-for="(tab, index) in items"
      :key="tab.name"
      :name="tab.name"
      :label="tab.title"
      :weight="items.length - index"
    >
      <A2uiNode
        v-if="tab.node"
        :key="tab.node.id"
        :node="tab.node"
      />
    </Tab>
  </Tabbed>
</template>
