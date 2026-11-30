<script setup lang="ts">
import { computed, useId } from 'vue';

const props = withDefaults(defineProps<{
  label?: string;
  variant?: string;
  options?: { label?: string; value: string }[];
  value?: string[];
  isValid?: boolean;
  validationErrors?: string[];
}>(), { isValid: undefined });

const emit = defineEmits<{
  'update:value': [value: string[]];
}>();

const name = useId();
const multiple = computed(() => props.variant === 'multipleSelection');
const selected = computed(() => props.value ?? []);

function toggle(value: string, checked: boolean) {
  if (!multiple.value) {
    emit('update:value', [value]);

    return;
  }
  emit('update:value', checked ? [...selected.value.filter((v) => v !== value), value] : selected.value.filter((v) => v !== value));
}
</script>

<template>
  <fieldset
    class="a2ui-choice-picker"
    :aria-invalid="isValid === false || undefined"
  >
    <legend v-if="label">
      {{ label }}
    </legend>
    <label
      v-for="option in options"
      :key="option.value"
      class="a2ui-choice"
    >
      <input
        :type="multiple ? 'checkbox' : 'radio'"
        :name="name"
        :value="option.value"
        :checked="selected.includes(option.value)"
        @change="toggle(option.value, ($event.target as HTMLInputElement).checked)"
      >
      {{ option.label ?? option.value }}
    </label>
    <p
      v-for="error in validationErrors"
      :key="error"
    >
      {{ error }}
    </p>
  </fieldset>
</template>

<style lang="scss" scoped>
.a2ui-choice-picker {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: none;
}

.a2ui-choice {
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
