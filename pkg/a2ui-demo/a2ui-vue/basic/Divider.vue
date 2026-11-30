<script setup lang="ts">
defineProps<{
  axis?: string;
}>();
</script>

<template>
  <div
    role="separator"
    class="a2ui-divider"
    :class="{ vertical: axis === 'vertical' }"
    :aria-orientation="axis === 'vertical' ? 'vertical' : 'horizontal'"
  />
</template>

<style lang="scss" scoped>
.a2ui-divider {
  align-self: stretch;
  border-top: 1px solid currentColor;
  margin: 4px 0;
  opacity: 0.4;

  &.vertical {
    border-top: none;
    border-left: 1px solid currentColor;
    margin: 0 4px;
  }
}
</style>
