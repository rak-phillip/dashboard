<script setup lang="ts">
import { RcSeparator } from '@components/RcSeparator';

defineProps<{
  axis?: string;
}>();
</script>

<template>
  <RcSeparator :orientation="axis === 'vertical' ? 'vertical' : 'horizontal'" />
</template>
