<script setup lang="ts">
// The A2UI runtime comes from the A2UI Demo extension; shell rewrites @pkg/ to the importing package.
import { A2uiExportedView } from '../a2ui-demo/host';
import view from './view.json';

defineProps<{ resource?: Record<string, any> }>();
</script>

<template>
  <A2uiExportedView
    :messages="view.messages"
    :resource="resource"
  />
</template>
