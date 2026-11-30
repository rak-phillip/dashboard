<script setup lang="ts">
import {
  computed, nextTick, ref, shallowRef, watch
} from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import type { ActionPayload } from '@a2ui/web_core/state';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { basicVueCatalog } from '../a2ui-vue/basic';
import { useFixturePlayer, type Fixture } from '../replay/fixture-player';
import { planReadinessPatch, type ReadinessPatchPlan } from '../replay/readiness-patch';
import { RECORDED_CHECKOUT_DEPLOYMENT } from '../replay/recorded-deployment';
import checkoutReadiness from '../fixtures/checkout-readiness.json';
import PatchReviewModal from './PatchReviewModal.vue';

const emit = defineEmits<{ reset: [] }>();

const { t } = useI18n(useStore());
const fixture = checkoutReadiness as Fixture;
const log = ref<{ direction: 'in' | 'out' | 'app' | 'error'; text: string }[]>([]);
const review = shallowRef<ReadinessPatchPlan>();
const reviewOpen = ref(false);
const patchApplied = ref(false);

const session = useA2uiSession({
  catalogs: [basicVueCatalog],
  onAction(action: ActionPayload) {
    log.value.push({ direction: 'out', text: `${ action.name } ${ JSON.stringify(action.context ?? {}) }` });

    if (action.name !== 'review_patch') {
      player.notifyAction(action.name);

      return;
    }

    if (patchApplied.value) {
      log.value.push({ direction: 'app', text: t('a2uiDemo.log.duplicate', {}, true) });

      return;
    }

    // The agent's action only asks for a review; Dashboard computes the patch
    // from the Deployment and continues only after the user confirms it.
    review.value = planReadinessPatch(action.context, RECORDED_CHECKOUT_DEPLOYMENT);
    reviewOpen.value = true;
    log.value.push({
      direction: 'app',
      text:      review.value.ok ? t('a2uiDemo.log.planned', { port: review.value.to }, true) : t('a2uiDemo.log.rejected', { reason: review.value.reason }, true)
    });
  },
});

const player = useFixturePlayer(fixture, {
  apply(messages) {
    const step = fixture.steps[player.nextStep.value];

    log.value.push({ direction: 'in', text: `${ step.label } (${ messages.length } messages)` });
    const errors = session.process(messages);

    errors.forEach((error) => log.value.push({ direction: 'error', text: `${ error.code }: ${ error.message }` }));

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
  log.value.push({ direction: 'app', text: t('a2uiDemo.log.applied', { operations: JSON.stringify(review.value.operations) }, true) });
  player.notifyAction('review_patch');
}

function closeReview() {
  if (reviewOpen.value) {
    reviewOpen.value = false;
    log.value.push({ direction: 'app', text: t('a2uiDemo.log.cancelled', {}, true) });
  }
}

const logEl = ref<HTMLElement>();

watch(() => log.value.length, async() => {
  await nextTick();
  logEl.value?.scrollTo?.({ top: logEl.value.scrollHeight });
});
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
      <section class="log">
        <h2>{{ t('a2uiDemo.page.log') }}</h2>
        <ol ref="logEl">
          <li
            v-for="(entry, index) in log"
            :key="index"
            :class="entry.direction"
          >
            <span class="direction">{{ entry.direction }}</span> {{ entry.text }}
          </li>
        </ol>
      </section>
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

.log {
  ol {
    max-height: 70vh;
    overflow: auto;
    padding: 0;
    list-style: none;
    font-family: monospace;
    font-size: 12px;
  }

  li {
    margin-bottom: 4px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .direction {
    font-weight: bold;
    text-transform: uppercase;
  }

  .error {
    color: var(--error);
  }
}
</style>
