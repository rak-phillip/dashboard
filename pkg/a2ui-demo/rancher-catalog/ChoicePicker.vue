<script setup lang="ts">
import { computed, useId } from 'vue';
import { RadioGroup } from '@components/Form/Radio';
import { Checkbox } from '@components/Form/Checkbox';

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

const name = `a2ui-choice-${ useId() }`;
const multiple = computed(() => props.variant === 'multipleSelection');
const selected = computed(() => props.value ?? []);
const options = computed(() => (props.options ?? []).map((o) => ({ label: o.label ?? o.value, value: o.value })));

function toggle(value: string, checked: boolean) {
  emit('update:value', checked ? [...selected.value.filter((v) => v !== value), value] : selected.value.filter((v) => v !== value));
}
</script>

<template>
  <div class="a2ui-rc-choice">
    <RadioGroup
      v-if="!multiple"
      :name="name"
      :label="label"
      :options="options"
      :value="selected[0]"
      mode="edit"
      @update:value="emit('update:value', [$event])"
    />
    <fieldset
      v-else
      class="checkboxes"
    >
      <legend v-if="label">
        {{ label }}
      </legend>
      <Checkbox
        v-for="option in options"
        :key="option.value"
        :label="option.label"
        :value="selected.includes(option.value)"
        mode="edit"
        @update:value="toggle(option.value, $event)"
      />
    </fieldset>
    <p
      v-for="error in validationErrors"
      :key="error"
      class="text-error"
    >
      {{ error }}
    </p>
  </div>
</template>

<style lang="scss" scoped>
.checkboxes {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: none;
}
</style>
