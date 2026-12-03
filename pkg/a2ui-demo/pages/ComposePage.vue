<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { useRoute } from 'vue-router';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import ComposeRun from './ComposeRun.vue';

const { t } = useI18n(useStore());
// Start over drops the conversation and the preview by remounting the run.
const run = ref(0);
// A draft's Edit button can open Compose while it's already open, so a new draft remounts the run too.
const route = useRoute();
// The draft being edited, if any, as ComposeRun reports it.
const editingTitle = ref<string>();
</script>

<template>
  <div class="a2ui-compose-page">
    <header class="masthead">
      <div>
        <h1 data-testid="a2ui-compose-heading">
          {{ editingTitle ? t('a2uiDemo.compose.editingTitle', { title: editingTitle }, true) : t('a2uiDemo.compose.title') }}
        </h1>
        <p class="subtitle">
          {{ editingTitle ? t('a2uiDemo.compose.editingSubtitle', {}, true) : t('a2uiDemo.compose.intro', {}, true) }}
        </p>
      </div>
      <RcButton
        variant="secondary"
        data-testid="a2ui-compose-start-over"
        @click="run++"
      >
        {{ t('a2uiDemo.compose.startOver') }}
      </RcButton>
    </header>
    <ComposeRun
      :key="`${ run }:${ route?.query?.draft ?? '' }`"
      @editing="editingTitle = $event"
    />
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
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;

  h1 {
    margin: 0;
  }

  .subtitle {
    margin: 4px 0 0;
    color: var(--muted);
  }
}
</style>
