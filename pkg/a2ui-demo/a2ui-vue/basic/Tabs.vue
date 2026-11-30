<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import A2uiNode from '../A2uiNode';
import { isComponentNode } from '@a2ui/web_core/resolution';

const props = defineProps<{
  tabs?: { title?: string; child?: unknown }[];
}>();

const id = useId();
const selected = ref(0);
const items = computed(() => (props.tabs ?? []).map((tab) => ({ title: String(tab.title ?? ''), node: isComponentNode(tab.child) ? tab.child : undefined })));

function move(delta: number) {
  selected.value = (selected.value + delta + items.value.length) % items.value.length;
}
</script>

<template>
  <div class="a2ui-tabs">
    <div
      role="tablist"
      class="a2ui-tablist"
      @keydown.right.prevent="move(1)"
      @keydown.left.prevent="move(-1)"
    >
      <button
        v-for="(tab, index) in items"
        :id="`${ id }-tab-${ index }`"
        :key="index"
        type="button"
        role="tab"
        class="a2ui-tab"
        :aria-selected="index === selected"
        :aria-controls="`${ id }-panel-${ index }`"
        :tabindex="index === selected ? 0 : -1"
        @click="selected = index"
      >
        {{ tab.title }}
      </button>
    </div>
    <div
      v-for="(tab, index) in items"
      v-show="index === selected"
      :id="`${ id }-panel-${ index }`"
      :key="index"
      role="tabpanel"
      :aria-labelledby="`${ id }-tab-${ index }`"
    >
      <A2uiNode
        v-if="tab.node"
        :key="tab.node.id"
        :node="tab.node"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.a2ui-tablist {
  display: flex;
  gap: 4px;
  margin-bottom: 8px;
  border-bottom: 1px solid currentColor;
}

// Host pages may style bare buttons globally; set what the tab relies on.
.a2ui-tab {
  min-height: 0;
  padding: 4px 12px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;

  &[aria-selected="true"] {
    border-bottom-color: currentColor;
    font-weight: bold;
  }
}
</style>
