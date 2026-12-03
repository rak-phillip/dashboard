<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcCodeMirror, type RcCodeMirrorLanguage } from '@components/RcCodeMirror';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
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
// Tab names become element ids, so paths like l10n/en-us.yaml are made id-safe.
const tabName = (path: string) => `file-${ path.replace(/[^a-z0-9]/gi, '-') }`;
// Highlighting RcCodeMirror has for each file; TypeScript reads well as JavaScript, the rest is plain.
const LANGUAGES: Record<string, RcCodeMirrorLanguage> = {
  json: 'json', yaml: 'yaml', ts: 'javascript', js: 'javascript'
};
const languageOf = (path: string) => LANGUAGES[path.split('.').pop() ?? ''];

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
      <Tabbed
        class="files"
        :side-tabs="true"
        :use-hash="false"
        :show-extension-tabs="false"
        :default-tab="tabName('view.json')"
        :aria-label="t('a2uiDemo.exportView.files')"
        data-testid="a2ui-export-files"
      >
        <Tab
          v-for="(path, index) in paths"
          :key="path"
          :name="tabName(path)"
          :label="path"
          :weight="paths.length - index"
          :show-header="false"
        >
          <div
            class="file-preview"
            :data-testid="`a2ui-export-preview-${ path }`"
          >
            <RcCodeMirror
              :model-value="files[path]"
              :language="languageOf(path)"
              read-only
              line-numbers
              line-wrapping
              :fold-gutter="false"
              :keymap-indicator="false"
            />
          </div>
        </Tab>
      </Tabbed>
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
  margin-top: 12px;
}

.file-preview {
  // Tabbed grows to fit its widest content; with its width contained, the editor wraps within
  // the tab instead of widening the modal.
  contain: inline-size;
  max-height: 360px;
  overflow: auto;
}

.how-to {
  margin: 12px 0 0;
  color: var(--muted);
}
</style>
