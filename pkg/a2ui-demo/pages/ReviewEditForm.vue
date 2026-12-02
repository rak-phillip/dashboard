<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcButton } from '@components/RcButton';
import { useI18n } from '@shell/composables/useI18n';
import type { EditableValues } from '../host/use-dashboard-a2ui-host';

const props = defineProps<{
  values: EditableValues;
  /** Labels by field name; a field without one is labeled with its name. */
  labels?: Record<string, string>;
}>();

const emit = defineEmits<{
  revise: [values: EditableValues];
  cancel: [];
}>();

const { t } = useI18n(useStore());

// Fields of Dashboard's own create forms; an extension's fields are labeled with their names.
const KNOWN_FIELDS = ['name', 'image', 'replicas', 'port', 'web'];

// A copy, so nothing reaches the plan until the user asks for the check.
const draft = ref<EditableValues>({ ...props.values });

// Enter in a field runs the check; Enter on a button keeps that button's own meaning.
function onEnter(event: KeyboardEvent) {
  if (event.target instanceof HTMLInputElement) {
    event.preventDefault();
    emit('revise', { ...draft.value });
  }
}

const labelFor = (key: string) => props.labels?.[key] ?? (KNOWN_FIELDS.includes(key) ? t(`a2uiDemo.edit.field.${ key }`) : key);
</script>

<template>
  <div
    class="review-edit"
    data-testid="a2ui-demo-review-edit"
    @keydown.enter="onEnter"
  >
    <p class="hint">
      {{ t('a2uiDemo.edit.hint') }}
    </p>
    <LabeledInput
      v-for="(_, key) in draft"
      :key="key"
      v-model:value="draft[key]"
      :label="labelFor(String(key))"
      :data-testid="`a2ui-demo-review-edit-${ key }`"
      mode="edit"
    />
    <div class="buttons">
      <RcButton
        variant="secondary"
        data-testid="a2ui-demo-review-edit-cancel"
        @click="emit('cancel')"
      >
        {{ t('a2uiDemo.edit.discard') }}
      </RcButton>
      <RcButton
        variant="primary"
        data-testid="a2ui-demo-review-edit-check"
        @click="emit('revise', { ...draft })"
      >
        {{ t('a2uiDemo.edit.check') }}
      </RcButton>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.review-edit {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hint {
  margin: 0;
  color: var(--muted);
}

.buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
