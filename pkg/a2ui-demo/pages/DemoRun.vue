<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import type { ActionPayload } from '@a2ui/web_core/state';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { dashboardVueCatalog, rancherVueCatalog } from '../rancher-catalog';
import { useFixturePlayer, type Fixture } from '../replay/fixture-player';
import { planReadinessPatch, type ReadinessPatchPlan } from '../replay/readiness-patch';
import { RECORDED_CHECKOUT_DEPLOYMENT } from '../replay/recorded-deployment';
import checkoutReadiness from '../fixtures/checkout-readiness.json';
import EventLog from './EventLog.vue';
import PatchReviewModal from './PatchReviewModal.vue';
import type { LogEntry } from './types';

const emit = defineEmits<{ reset: [] }>();

const { t } = useI18n(useStore());
const fixture = checkoutReadiness as Fixture;
const log = ref<LogEntry[]>([]);
const review = shallowRef<ReadinessPatchPlan>();
const reviewOpen = ref(false);
const patchApplied = ref(false);
/** The log entry for the review attempt in progress; its summary is updated with the outcome. */
let reviewEntry: LogEntry | undefined;

function startReviewEntry(action: ActionPayload, plan: ReadinessPatchPlan) {
  const port = (action.context as Record<string, unknown> | undefined)?.readinessProbePort;
  const outcome = plan.ok ? t('a2uiDemo.log.planned', { port: plan.to }, true) : t(`a2uiDemo.review.rejected.${ plan.reason }`, {}, true);
  const entry: LogEntry = {
    kind:    'review',
    summary: t('a2uiDemo.log.review', { port: String(port ?? ''), outcome }, true),
    details: [`${ action.name } ${ JSON.stringify(action.context ?? {}, null, 2) }`],
  };

  log.value.push(entry);
  reviewEntry = log.value[log.value.length - 1];
}

function finishReviewEntry(outcomeKey: string, detail?: string) {
  if (!reviewEntry) {
    return;
  }

  reviewEntry.summary = `${ reviewEntry.summary } · ${ t(outcomeKey, {}, true) }`;
  if (detail) {
    reviewEntry.details?.push(detail);
  }
  reviewEntry = undefined;
}

const session = useA2uiSession({
  catalogs: [rancherVueCatalog, dashboardVueCatalog],
  onAction(action: ActionPayload) {
    if (action.name !== 'review_patch') {
      log.value.push({
        kind: 'out', summary: action.name, details: [JSON.stringify(action.context ?? {}, null, 2)]
      });
      player.notifyAction(action.name);

      return;
    }

    if (patchApplied.value) {
      log.value.push({ kind: 'review', summary: t('a2uiDemo.log.duplicate', {}, true) });

      return;
    }

    // The agent's action only asks for a review; Dashboard computes the patch
    // from the Deployment and continues only after the user confirms it.
    review.value = planReadinessPatch(action.context, RECORDED_CHECKOUT_DEPLOYMENT);
    reviewOpen.value = true;
    startReviewEntry(action, review.value);
  },
});

const player = useFixturePlayer(fixture, {
  apply(messages) {
    const step = fixture.steps[player.nextStep.value];
    const errors = session.process(messages);

    log.value.push({
      kind:    'in',
      summary: t('a2uiDemo.log.step', { label: step.label, count: messages.length }, true),
      details: messages.map((message) => JSON.stringify(message, null, 2)),
    });
    errors.forEach((error) => log.value.push({ kind: 'error', summary: `${ error.code }: ${ error.message }` }));

    return errors;
  },
});

const status = computed(() => {
  switch (player.state.value) {
  case 'waiting':
    return player.waitingFor.value === 'review_patch' ? t('a2uiDemo.page.waitingReview') : t('a2uiDemo.page.waiting', { action: player.waitingFor.value }, true);
  case 'done':
    return t('a2uiDemo.page.done');
  case 'failed':
    return player.failure.value?.step;
  default:
    return '';
  }
});

function confirmPatch() {
  if (!review.value?.ok || patchApplied.value) {
    return;
  }

  patchApplied.value = true;
  reviewOpen.value = false;
  finishReviewEntry('a2uiDemo.log.applied', JSON.stringify(review.value.operations, null, 2));
  player.notifyAction('review_patch');
}

function closeReview() {
  if (reviewOpen.value) {
    reviewOpen.value = false;
    finishReviewEntry('a2uiDemo.log.cancelled');
  }
}
</script>

<template>
  <div class="demo-run">
    <div class="controls">
      <RcButton
        variant="primary"
        :disabled="player.state.value !== 'idle'"
        data-testid="a2ui-demo-play"
        @click="player.play()"
      >
        {{ t('a2uiDemo.page.play') }}
      </RcButton>
      <RcButton
        variant="secondary"
        data-testid="a2ui-demo-reset"
        @click="emit('reset')"
      >
        {{ t('a2uiDemo.page.reset') }}
      </RcButton>
      <span
        class="status"
        aria-live="polite"
      >{{ status }}</span>
    </div>

    <div class="panes">
      <div class="surfaces">
        <A2uiSurface
          v-for="surface in session.surfaces.value"
          :key="surface.id"
          :surface="surface"
          :catalogs="session.catalogs"
        />
      </div>
      <EventLog :entries="log" />
    </div>

    <PatchReviewModal
      :show="reviewOpen"
      :plan="review"
      @confirm="confirmPatch"
      @close="closeReview"
    />
  </div>
</template>

<style lang="scss" scoped>
.controls {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}

.panes {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: 16px;
}
</style>
