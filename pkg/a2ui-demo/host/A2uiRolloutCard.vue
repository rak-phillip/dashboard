<script setup lang="ts">
import { useStore } from 'vuex';
import { Banner } from '@components/Banner';
import { BadgeState } from '@components/BadgeState';
import { RcSection } from '@components/RcSection';
import { useI18n } from '@shell/composables/useI18n';
import type { DashboardA2uiHost } from './use-dashboard-a2ui-host';

// Progress of the rollout after a confirmed write, with links to what the write touched.
const props = defineProps<{ host: DashboardA2uiHost }>();
const {
  rollout, rolloutPercent, rolloutText, writtenLinks, isCreate, appUrl
} = props.host;
const { t } = useI18n(useStore());
</script>

<template>
  <RcSection
    v-if="rollout.state.value !== 'idle'"
    class="rollout-card"
    type="secondary"
    background="secondary"
    mode="no-header"
    :expandable="false"
    data-testid="a2ui-live-rollout"
  >
    <Banner
      v-if="rollout.state.value === 'ready' && rollout.status.value"
      class="rollout-banner"
      color="success"
      :label="t(isCreate ? 'a2uiDemo.live.createSuccessBanner' : 'a2uiDemo.live.rolloutSuccessBanner', {
        name: rollout.status.value.name, namespace: rollout.status.value.namespace, ready: rollout.status.value.ready, desired: rollout.status.value.desired
      }, true)"
    />
    <div class="rollout-header">
      <strong class="rollout-title">{{ t('a2uiDemo.live.rolloutTitle') }}</strong>
      <BadgeState
        :color="rollout.state.value === 'ready' ? 'bg-success' : rollout.state.value === 'rolling' ? 'bg-info' : 'bg-warning'"
        :label="t(`a2uiDemo.live.rolloutBadge.${ rollout.state.value }`)"
      />
      <span
        v-if="rollout.status.value"
        class="rollout-count"
      >
        {{ t('a2uiDemo.resourceSummary.count', { ready: rollout.status.value.ready, desired: rollout.status.value.desired }, true) }}
      </span>
    </div>
    <div
      class="rollout-bar"
      role="progressbar"
      :aria-label="t('a2uiDemo.live.rolloutTitle')"
      :aria-valuenow="rolloutPercent"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <div
        class="rollout-bar-fill"
        :style="{ width: `${ rolloutPercent }%` }"
      />
    </div>
    <p class="rollout-detail">
      {{ rolloutText }}
    </p>
    <p
      v-if="writtenLinks.length || appUrl"
      class="rollout-links"
      data-testid="a2ui-live-written-links"
    >
      <span>{{ t('a2uiDemo.live.openInDashboard') }}</span>
      <a
        v-if="appUrl"
        :href="appUrl"
        target="_blank"
        rel="noopener noreferrer nofollow"
        data-testid="a2ui-live-open-app"
      >{{ t('a2uiDemo.live.openApp', { name: rollout.status.value?.name ?? '' }, true) }}</a>
      <router-link
        v-for="link in writtenLinks"
        :key="link.key"
        :to="link.to"
      >
        {{ link.label }}
      </router-link>
    </p>
  </RcSection>
</template>

<style lang="scss" scoped>
.rollout-banner {
  margin: 0 0 12px;
}

.rollout-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.rollout-count {
  margin-left: auto;
  color: var(--muted);
}

.rollout-bar {
  height: 8px;
  overflow: hidden;
  background: var(--border);
  border-radius: 4px;
}

.rollout-bar-fill {
  height: 100%;
  background: var(--success);
  transition: width 200ms ease;
}

.rollout-detail {
  margin: 8px 0 0;
}

.rollout-links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 8px 0 0;
}
</style>
