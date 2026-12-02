<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { useRoute } from 'vue-router';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { useI18n } from '@shell/composables/useI18n';
import ComposeRun from './ComposeRun.vue';

const { t } = useI18n(useStore());
// Start over drops the conversation and the preview by remounting the run.
const run = ref(0);
// A draft's Edit button can open Compose while it's already open, so a new draft remounts the run too.
const route = useRoute();
</script>

<template>
  <div class="a2ui-compose-page">
    <header class="masthead">
      <h1>{{ t('a2uiDemo.compose.title') }}</h1>
      <RcButton
        variant="secondary"
        data-testid="a2ui-compose-start-over"
        @click="run++"
      >
        {{ t('a2uiDemo.compose.startOver') }}
      </RcButton>
    </header>
    <Banner
      color="info"
      :label="t('a2uiDemo.compose.intro', {}, true)"
    />
    <ComposeRun :key="`${ run }:${ route?.query?.draft ?? '' }`" />
  </div>
</template>

<style lang="scss" scoped>
.a2ui-compose-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.masthead {
  display: flex;
  align-items: center;
  justify-content: space-between;

  h1 {
    margin: 0;
  }
}
</style>
