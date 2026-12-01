<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import DemoRun from './DemoRun.vue';
import LiveRun from './LiveRun.vue';
import ViewsRun from './ViewsRun.vue';

type Mode = 'replay' | 'live' | 'views';

const MODES: { mode: Mode; label: string; badge: string }[] = [
  {
    mode: 'replay', label: 'a2uiDemo.page.modeReplay', badge: 'a2uiDemo.page.replayBadge'
  },
  {
    mode: 'live', label: 'a2uiDemo.page.modeLive', badge: 'a2uiDemo.page.liveBadge'
  },
  {
    mode: 'views', label: 'a2uiDemo.page.modeViews', badge: 'a2uiDemo.page.viewsBadge'
  },
];

const { t } = useI18n(useStore());
const mode = ref<Mode>('replay');
const run = ref(0);
// A saved view's prompt, asked again in Live mode ("Regenerate").
const regenerate = ref<{ namespace: string; prompt: string }>();

function choose(next: Mode) {
  if (next !== mode.value) {
    mode.value = next;
    run.value = 0;
    regenerate.value = undefined;
  }
}

function onRegenerate(request: { namespace: string; prompt: string }) {
  choose('live');
  regenerate.value = request;
}
</script>

<template>
  <div class="a2ui-demo">
    <header class="masthead">
      <h1>{{ t('a2uiDemo.page.title') }}</h1>
      <span class="badge">{{ t(MODES.find((m) => m.mode === mode)?.badge ?? '') }}</span>
      <div
        class="modes"
        role="group"
        :aria-label="t('a2uiDemo.page.modeLabel')"
      >
        <RcButton
          v-for="entry in MODES"
          :key="entry.mode"
          :variant="mode === entry.mode ? 'primary' : 'secondary'"
          size="small"
          :aria-pressed="mode === entry.mode"
          :data-testid="`a2ui-mode-${ entry.mode }`"
          @click="choose(entry.mode)"
        >
          {{ t(entry.label) }}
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
      v-else-if="mode === 'live'"
      :key="`live-${ run }`"
      :ask-first="regenerate"
      @reset="run++"
    />
    <ViewsRun
      v-else
      @regenerate="onRegenerate"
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
