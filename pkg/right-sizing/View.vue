<script setup lang="ts">
// The A2UI runtime comes from the A2UI Demo package; shell rewrites @pkg/ to the importing package.
import { A2uiExportedView } from '../a2ui-demo/host';
import view from './view.json';
// The runtime's strings, filled in only where Dashboard doesn't have them.
import strings from './a2ui-strings.json';

defineProps<{ resource?: Record<string, any> }>();
</script>

<template>
  <A2uiExportedView
    :messages="view.messages"
    :resource="resource"
    :strings="strings"
  />
</template>
