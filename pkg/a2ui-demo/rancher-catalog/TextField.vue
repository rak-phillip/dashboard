<script setup lang="ts">
import { computed } from 'vue';
import { LabeledInput } from '@components/Form/LabeledInput';

const props = withDefaults(defineProps<{
  label?: string;
  value?: string | number;
  placeholder?: string;
  variant?: string;
  isValid?: boolean;
  validationErrors?: string[];
}>(), { isValid: undefined });

const emit = defineEmits<{
  'update:value': [value: string];
}>();

const TYPES: Record<string, string> = {
  shortText: 'text',
  number:    'number',
  obscured:  'password',
  longText:  'multiline',
};

// LabeledInput validates through `rules`; the agent's checks are already
// evaluated by core, so each rule just reports the current errors.
const rules = computed(() => (props.validationErrors ?? []).map((error) => () => error));
</script>

<template>
  <LabeledInput
    :label="label"
    :value="value"
    :placeholder="placeholder"
    :type="TYPES[variant ?? 'shortText'] ?? 'text'"
    :rules="rules"
    :require-dirty="false"
    mode="edit"
    @update:value="emit('update:value', $event)"
  />
</template>
