<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import DemoRun from './DemoRun.vue';

const { t } = useI18n(useStore());
const run = ref(0);
</script>

<template>
  <div class="a2ui-demo">
    <header class="masthead">
      <h1>{{ t('a2uiDemo.page.title') }}</h1>
      <span class="badge">{{ t('a2uiDemo.page.replayBadge') }}</span>
    </header>
    <DemoRun
      :key="run"
      :focus-play="run > 0"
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
</style>
