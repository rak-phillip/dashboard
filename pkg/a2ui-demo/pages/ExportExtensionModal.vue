<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { useI18n } from '@shell/composables/useI18n';
import { downloadFile, generateZip } from '@shell/utils/download';
import { exportExtension, suggestExtensionName } from '../host/extension-export';
import type { SavedView } from '../host/saved-views';

// Turns a composed view into a UI extension package: name it, look through the files, download a zip.
const props = defineProps<{ show: boolean; view: SavedView }>();
const emit = defineEmits<{ close: [] }>();

const store = useStore();
const { t } = useI18n(store);
// The runtime's strings as Dashboard loaded them from A2UI Demo, copied so the package stands alone.
const strings = computed<Record<string, unknown> | undefined>(() => store.state.i18n?.translations?.['en-us']?.a2uiDemo);
const name = ref(suggestExtensionName(props.view.title));
const selected = ref('view.json');
const downloading = ref(false);
const downloadError = ref<string>();

watch(() => [props.show, props.view.id], () => {
  if (props.show) {
    name.value = suggestExtensionName(props.view.title);
    downloadError.value = undefined;
  }
});

const result = computed(() => exportExtension(props.view, { name: name.value.trim(), strings: strings.value }));
const files = computed(() => (result.value.ok ? result.value.files : {}));
const paths = computed(() => Object.keys(files.value));

async function download() {
  if (!result.value.ok) {
    return;
  }
  const pkg = name.value.trim();

  downloading.value = true;
  downloadError.value = undefined;
  try {
    const zip = await generateZip(Object.fromEntries(Object.entries(result.value.files).map(([path, text]) => [`${ pkg }/${ path }`, text])));

    await downloadFile(`${ pkg }.zip`, zip, 'application/zip');
  } catch (e) {
    downloadError.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <RcModal
    :show="show"
    :title="t('a2uiDemo.exportView.title')"
    size="large"
    data-testid="a2ui-export-modal"
    @close="emit('close')"
  >
    <p>{{ t('a2uiDemo.exportView.intro') }}</p>
    <LabeledInput
      v-model:value="name"
      :label="t('a2uiDemo.exportView.name')"
      :require-dirty="false"
      data-testid="a2ui-export-name"
    />
    <Banner
      v-if="!result.ok"
      color="error"
      :label="t('a2uiDemo.exportView.failed', { reason: result.reason }, true)"
      data-testid="a2ui-export-failed"
    />
    <template v-else>
      <div class="files">
        <ul
          class="file-list"
          :aria-label="t('a2uiDemo.exportView.files')"
        >
          <li
            v-for="path in paths"
            :key="path"
          >
            <RcButton
              :variant="path === selected ? 'secondary' : 'ghost'"
              size="small"
              :aria-pressed="path === selected"
              :data-testid="`a2ui-export-file-${ path }`"
              @click="selected = path"
            >
              {{ path }}
            </RcButton>
          </li>
        </ul>
        <pre
          class="file-preview"
          data-testid="a2ui-export-preview"
        >{{ files[selected] ?? '' }}</pre>
      </div>
      <p class="how-to">
        {{ t('a2uiDemo.exportView.howTo', { name: name.trim() }, true) }}
      </p>
    </template>
    <Banner
      v-if="downloadError"
      color="error"
      :label="t('a2uiDemo.exportView.downloadFailed', { detail: downloadError }, true)"
    />
    <template #actions>
      <RcButton
        variant="secondary"
        data-testid="a2ui-export-close"
        @click="emit('close')"
      >
        {{ t('a2uiDemo.exportView.close') }}
      </RcButton>
      <RcButton
        variant="primary"
        :disabled="!result.ok || downloading"
        data-testid="a2ui-export-download"
        @click="download"
      >
        {{ downloading ? t('a2uiDemo.exportView.downloading') : t('a2uiDemo.exportView.download', { name: name.trim() }, true) }}
      </RcButton>
    </template>
  </RcModal>
</template>

<style lang="scss" scoped>
.files {
  display: grid;
  grid-template-columns: minmax(160px, auto) 1fr;
  gap: 12px;
  margin-top: 12px;
}

.file-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.file-preview {
  max-height: 360px;
  margin: 0;
  overflow: auto;
  white-space: pre;
}

.how-to {
  margin: 12px 0 0;
  color: var(--muted);
}
</style>
