<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { RcIcon } from '@components/RcIcon';
import { useI18n } from '@shell/composables/useI18n';
import { flexStyle } from '../a2ui-vue/basic/layout';

// What a template over a list shows when the list is empty. A ChildList template renders nothing
// for no rows, and Basic Catalog List has no empty text, so this sits next to it and watches the
// same data path: a loading line until the list is written, the text when it's empty, nothing
// otherwise. Rancher Components has no empty state to render this with (gap log C34).
const props = defineProps<{
  /** The list the template reads, for example {"@path": "/data/claims"}. */
  rows?: unknown;
  text?: string;
  weight?: number;
}>();

const { t } = useI18n(useStore());
const state = computed(() => {
  if (props.rows === undefined || props.rows === null) {
    return 'loading';
  }

  return Array.isArray(props.rows) && props.rows.length === 0 ? 'empty' : 'filled';
});
</script>

<template>
  <p
    v-if="state !== 'filled'"
    class="a2ui-empty-state"
    :class="state"
    :style="flexStyle(undefined, undefined, weight)"
    role="status"
    data-testid="a2ui-empty-state"
  >
    <RcIcon
      :type="state === 'loading' ? 'spinner' : 'info-circle'"
      :class="{ 'icon-spin': state === 'loading' }"
      size="small"
      status="inherit"
      :aria-hidden="true"
    />
    <span v-if="state === 'loading'">{{ t('a2uiDemo.emptyState.loading') }}</span>
    <!-- Hosts can pass richer content, such as a link, in place of the text. -->
    <span v-else><slot>{{ text || t('a2uiDemo.emptyState.default') }}</slot></span>
  </p>
</template>

<style lang="scss" scoped>
.a2ui-empty-state {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 12px 16px;
  border: 1px dashed var(--border);
  border-radius: var(--border-radius);
  color: var(--muted);

  &.loading {
    border-style: none;
    padding-left: 0;
  }
}
</style>
