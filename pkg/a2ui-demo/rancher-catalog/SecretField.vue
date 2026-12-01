<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from 'vuex';
import { LabeledInput } from '@components/Form/LabeledInput';
import { useI18n } from '@shell/composables/useI18n';
import { useSecretValues } from './secret-values';

// A password input whose value stays in the browser: it goes to the host's secret values, never
// to the A2UI data model, so neither the agent nor an action context ever carries it.
const props = defineProps<{
  name?: string;
  label?: string;
  description?: string;
}>();

const { t } = useI18n(useStore());
const secretValues = useSecretValues();
const value = ref('');

function update(next: string) {
  value.value = next;
  if (props.name) {
    secretValues?.set(props.name, next);
  }
}
</script>

<template>
  <div class="secret-field">
    <LabeledInput
      :label="label || name"
      :value="value"
      type="password"
      :sub-label="description"
      :disabled="!secretValues || !name"
      :placeholder="secretValues ? undefined : t('a2uiDemo.secretField.unavailable', {}, true)"
      :require-dirty="false"
      autocomplete="new-password"
      mode="edit"
      @update:value="update"
    />
    <p class="secret-note">
      {{ t('a2uiDemo.secretField.note', {}, true) }}
    </p>
  </div>
</template>

<style lang="scss" scoped>
.secret-note {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--muted);
}
</style>
