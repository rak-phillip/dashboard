<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { Checkbox } from '@components/Form/Checkbox';
import { useI18n } from '@shell/composables/useI18n';
import type { SavedView } from './saved-views';
import { watchTargets } from './view-watch';
import { isWatched, setWatched, WATCH_INTERVAL_MS } from './view-watcher';

// "Notify me" for one saved view, in this browser only.
const props = defineProps<{ view: SavedView }>();

const store = useStore();
const { t } = useI18n(store);

const ref = computed(() => ({
  cluster: String(store.getters['clusterId']), namespace: props.view.namespace, id: props.view.id, title: props.view.title
}));
const watchable = computed(() => watchTargets(props.view.messages).length > 0);
const watched = computed({
  get: () => isWatched(ref.value),
  set: (on: boolean) => setWatched(ref.value, on),
});
</script>

<template>
  <Checkbox
    v-if="watchable"
    v-model:value="watched"
    class="watch-toggle"
    :label="t('a2uiDemo.views.notify')"
    :tooltip="t('a2uiDemo.views.notifyHelp', { seconds: WATCH_INTERVAL_MS / 1000 }, true)"
    data-testid="a2ui-view-notify"
  />
</template>

<style lang="scss" scoped>
.watch-toggle {
  white-space: nowrap;
}
</style>
