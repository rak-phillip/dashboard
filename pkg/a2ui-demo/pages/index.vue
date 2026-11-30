<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import DemoRun from './DemoRun.vue';
import LiveRun from './LiveRun.vue';

type Mode = 'replay' | 'live';

const { t } = useI18n(useStore());
const mode = ref<Mode>('replay');
const run = ref(0);

function choose(next: Mode) {
  if (next !== mode.value) {
    mode.value = next;
    run.value = 0;
  }
}
</script>

<template>
  <div class="a2ui-demo">
    <header class="masthead">
      <h1>{{ t('a2uiDemo.page.title') }}</h1>
      <span class="badge">{{ t(mode === 'live' ? 'a2uiDemo.page.liveBadge' : 'a2uiDemo.page.replayBadge') }}</span>
      <div
        class="modes"
        role="group"
        :aria-label="t('a2uiDemo.page.modeLabel')"
      >
        <RcButton
          :variant="mode === 'replay' ? 'primary' : 'secondary'"
          size="small"
          :aria-pressed="mode === 'replay'"
          data-testid="a2ui-mode-replay"
          @click="choose('replay')"
        >
          {{ t('a2uiDemo.page.modeReplay') }}
        </RcButton>
        <RcButton
          :variant="mode === 'live' ? 'primary' : 'secondary'"
          size="small"
          :aria-pressed="mode === 'live'"
          data-testid="a2ui-mode-live"
          @click="choose('live')"
        >
          {{ t('a2uiDemo.page.modeLive') }}
        </RcButton>
      </div>
    </header>
    <DemoRun
      v-if="mode === 'replay'"
      :key="`replay-${ run }`"
      :focus-play="run > 0"
      @reset="run++"
    />
    <LiveRun
      v-else
      :key="`live-${ run }`"
      @reset="run++"
    />
  </div>
</template>

<style lang="scss" scoped>
.a2ui-demo {
  padding: 16px;
}

.masthead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;

  h1 {
    margin: 0;
  }
}

.badge {
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: 12px;
  font-size: 12px;
}

.modes {
  display: flex;
  gap: 4px;
  margin-left: auto;
}
</style>
