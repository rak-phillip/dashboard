<script setup lang="ts">
import { useId } from 'vue';

withDefaults(defineProps<{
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

const id = useId();
const INPUT_TYPES: Record<string, string> = { number: 'number', obscured: 'password' };
</script>

<template>
  <div class="a2ui-text-field">
    <label :for="id">{{ label }}</label>
    <textarea
      v-if="variant === 'longText'"
      :id="id"
      :value="value"
      :placeholder="placeholder"
      :aria-invalid="isValid === false || undefined"
      @input="emit('update:value', ($event.target as HTMLTextAreaElement).value)"
    />
    <input
      v-else
      :id="id"
      :type="INPUT_TYPES[variant ?? ''] ?? 'text'"
      :value="value"
      :placeholder="placeholder"
      :aria-invalid="isValid === false || undefined"
      @input="emit('update:value', ($event.target as HTMLInputElement).value)"
    >
    <p
      v-for="error in validationErrors"
      :key="error"
      class="a2ui-text-field-error"
    >
      {{ error }}
    </p>
  </div>
</template>

<style lang="scss" scoped>
.a2ui-text-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.a2ui-text-field-error {
  margin: 0;
}
</style>
