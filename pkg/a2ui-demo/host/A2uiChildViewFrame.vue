<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import jsyaml from 'js-yaml';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import FileDiff from '@shell/components/FileDiff.vue';
import { useI18n } from '@shell/composables/useI18n';
import type { DashboardA2uiHost } from './use-dashboard-a2ui-host';

// Wraps a page's agent surface. A child view (opened by a host action such as view_revision_diff)
// takes its place with a breadcrumb; the surface stays mounted, so Back returns to it as it was.
const props = defineProps<{ host: DashboardA2uiHost }>();

const { t } = useI18n(useStore());
const view = computed(() => props.host.child.view.value);

const heading = computed(() => {
  const v = view.value;

  if (!v) {
    return '';
  }

  return v.diff?.ok ? t('a2uiDemo.child.revisionDiff', {
    name: v.name, from: v.diff.from, to: v.diff.to
  }, true) : t('a2uiDemo.child.revisionDiffPending', { name: v.name, revision: v.revision }, true);
});

const diff = computed(() => (view.value?.diff?.ok ? { orig: jsyaml.dump(view.value.diff.before), neu: jsyaml.dump(view.value.diff.after) } : undefined));
</script>

<template>
  <div class="a2ui-child-frame">
    <section
      v-if="view"
      class="child-view"
      data-testid="a2ui-child-view"
    >
      <nav
        class="crumbs"
        :aria-label="t('a2uiDemo.child.answer')"
      >
        <RcButton
          variant="link"
          data-testid="a2ui-child-back"
          @click="host.child.close()"
        >
          {{ t('a2uiDemo.child.answer') }}
        </RcButton>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{{ heading }}</span>
      </nav>
      <p
        v-if="view.pending"
        class="note"
      >
        {{ t('a2uiDemo.child.loading') }}
      </p>
      <Banner
        v-else-if="view.diff && !view.diff.ok"
        color="warning"
        :label="t(`a2uiDemo.child.${ view.diff.reason }`, {}, true)"
      />
      <template v-else-if="diff">
        <p class="note">
          {{ t('a2uiDemo.child.masked', {}, true) }}
        </p>
        <FileDiff
          :filename="`${ view.name }-pod-template.yaml`"
          :orig="diff.orig"
          :neu="diff.neu"
          :side-by-side="true"
          :auto-resize="false"
          :min-height="300"
        />
      </template>
      <RcButton
        variant="secondary"
        class="back"
        @click="host.child.close()"
      >
        {{ t('a2uiDemo.child.back') }}
      </RcButton>
    </section>
    <div v-show="!view">
      <slot />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.child-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.crumbs {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
}

.note {
  margin: 0;
  color: var(--muted);
}

.back {
  align-self: flex-start;
}
</style>
