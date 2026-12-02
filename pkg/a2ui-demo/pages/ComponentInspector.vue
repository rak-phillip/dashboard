<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { BadgeState } from '@components/BadgeState';
import { LabeledInput } from '@components/Form/LabeledInput';
import { Checkbox } from '@components/Form/Checkbox';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import { useI18n } from '@shell/composables/useI18n';
import type { VueCatalog } from '../a2ui-vue';
import {
  buildComponentTree,
  fieldsForComponent,
  formatBinding,
  isBinding,
  moveChildComponent,
  removeComponent,
  updateComponentProp,
  validateEditedMessages,
  type InspectorField,
} from '../host/compose-inspector';

// Schema-generated property inspector + component-tree outline for Compose: lets the author
// rename headings, columns, or filters and reorder/remove components without calling the model.
// Every edit is validated through web_core before updating the preview.
const props = defineProps<{
  messages: readonly unknown[];
  catalogs: readonly VueCatalog[];
  canUndo: boolean;
}>();

const emit = defineEmits<{
  update: [messages: unknown[]];
  undo: [];
}>();

const { t } = useI18n(useStore());

const tree = computed(() => buildComponentTree(props.messages));
const selectedId = ref<string>('root');
const validationError = ref<string>();

watch(tree, (nodes) => {
  if (!nodes.some((n) => n.id === selectedId.value)) {
    selectedId.value = nodes[0]?.id ?? '';
  }
}, { immediate: true });

const selected = computed(() => tree.value.find((n) => n.id === selectedId.value));
const fields = computed(() => (selected.value ? fieldsForComponent(selected.value.component) : []));

function commit(next: unknown[]) {
  const errors = validateEditedMessages(next, props.catalogs);

  if (errors.length) {
    validationError.value = errors.join('\n');

    return;
  }

  validationError.value = undefined;
  emit('update', next);
}

function setString(field: InspectorField, raw: string) {
  if (!selected.value) {
    return;
  }
  const value = !raw && !field.required ? undefined : raw;

  commit(updateComponentProp(props.messages, selected.value.id, field.name, value));
}

function setNumber(field: InspectorField, raw: string) {
  if (!selected.value) {
    return;
  }
  if (raw === '' && !field.required) {
    commit(updateComponentProp(props.messages, selected.value.id, field.name, undefined));

    return;
  }
  const num = Number(raw);

  if (!Number.isNaN(num)) {
    commit(updateComponentProp(props.messages, selected.value.id, field.name, num));
  }
}

function setBoolean(field: InspectorField, value: boolean) {
  if (!selected.value) {
    return;
  }

  commit(updateComponentProp(props.messages, selected.value.id, field.name, value));
}

function setEnum(field: InspectorField, raw: string) {
  if (!selected.value) {
    return;
  }
  const value = !raw && !field.required ? undefined : raw;

  commit(updateComponentProp(props.messages, selected.value.id, field.name, value));
}

function setListItem(field: InspectorField, index: number, raw: string) {
  if (!selected.value) {
    return;
  }
  const current = Array.isArray(selected.value.props[field.name]) ? [...selected.value.props[field.name]] : [];

  current[index] = raw;
  commit(updateComponentProp(props.messages, selected.value.id, field.name, current));
}

function moveSelected(delta: -1 | 1) {
  const node = selected.value;

  if (!node?.parentId || node.childIndex === undefined) {
    return;
  }

  commit(moveChildComponent(props.messages, node.parentId, node.childIndex, node.childIndex + delta));
}

function removeSelected() {
  const node = selected.value;

  if (!node || node.id === 'root') {
    return;
  }

  commit(removeComponent(props.messages, node.id, node.parentId));
}

function enumOptions(field: InspectorField) {
  const opts = (field.options ?? []).map((value) => ({ label: value, value }));

  return field.required ? opts : [{ label: t('a2uiDemo.inspector.defaultOption'), value: '' }, ...opts];
}

const canMoveUp = computed(() => !!selected.value?.parentId && (selected.value.childIndex ?? 0) > 0);
const canMoveDown = computed(() => !!selected.value?.parentId && selected.value.childIndex !== undefined && selected.value.siblingCount !== undefined && selected.value.childIndex < selected.value.siblingCount - 1);
const canRemove = computed(() => !!selected.value && selected.value.id !== 'root');
</script>

<template>
  <div
    class="component-inspector"
    data-testid="a2ui-compose-inspector"
  >
    <header class="inspector-header">
      <div>
        <strong>{{ t('a2uiDemo.inspector.title') }}</strong>
        <span class="note">{{ t('a2uiDemo.inspector.subtitle') }}</span>
      </div>
      <RcButton
        size="small"
        variant="secondary"
        :disabled="!canUndo"
        data-testid="a2ui-inspector-undo"
        @click="emit('undo')"
      >
        {{ t('a2uiDemo.inspector.undo') }}
      </RcButton>
    </header>

    <Banner
      v-if="validationError"
      color="error"
      :label="validationError"
      data-testid="a2ui-inspector-error"
    />

    <div class="inspector-body">
      <div class="outline">
        <div class="pane-title">
          {{ t('a2uiDemo.inspector.outline') }}
        </div>
        <ul
          class="tree"
          role="tree"
          :aria-label="t('a2uiDemo.inspector.outline')"
        >
          <li
            v-for="node in tree"
            :key="node.id"
            role="treeitem"
            tabindex="0"
            class="tree-item"
            :class="{ selected: node.id === selectedId }"
            :aria-selected="node.id === selectedId"
            :style="{ paddingLeft: `${ 8 + node.depth * 14 }px` }"
            :data-testid="`a2ui-inspector-node-${ node.id }`"
            @click="selectedId = node.id; validationError = undefined"
            @keydown.enter.prevent="selectedId = node.id; validationError = undefined"
            @keydown.space.prevent="selectedId = node.id; validationError = undefined"
          >
            {{ node.label }}
          </li>
        </ul>
      </div>

      <div
        v-if="selected"
        class="properties"
      >
        <div class="properties-header">
          <div class="pane-title">
            {{ selected.component }}
            <span class="node-id">{{ selected.id }}</span>
          </div>
          <div class="node-actions">
            <RcButton
              size="small"
              variant="secondary"
              :disabled="!canMoveUp"
              data-testid="a2ui-inspector-move-up"
              @click="moveSelected(-1)"
            >
              {{ t('a2uiDemo.inspector.moveUp') }}
            </RcButton>
            <RcButton
              size="small"
              variant="secondary"
              :disabled="!canMoveDown"
              data-testid="a2ui-inspector-move-down"
              @click="moveSelected(1)"
            >
              {{ t('a2uiDemo.inspector.moveDown') }}
            </RcButton>
            <RcButton
              size="small"
              variant="secondary"
              :disabled="!canRemove"
              data-testid="a2ui-inspector-remove"
              @click="removeSelected"
            >
              {{ t('a2uiDemo.inspector.remove') }}
            </RcButton>
          </div>
        </div>

        <p
          v-if="!fields.length"
          class="note"
        >
          {{ t('a2uiDemo.inspector.noFields') }}
        </p>

        <div
          v-for="field in fields"
          :key="`${ selected.id }:${ field.name }`"
          class="field"
        >
          <template v-if="isBinding(selected.props[field.name])">
            <div class="binding-row">
              <span class="field-label">{{ field.name }}</span>
              <BadgeState
                color="bg-info"
                :label="formatBinding(selected.props[field.name])"
                :data-testid="`a2ui-inspector-binding-${ field.name }`"
              />
            </div>
            <p class="note">
              {{ t('a2uiDemo.inspector.boundNote') }}
            </p>
          </template>

          <LabeledInput
            v-else-if="field.kind === 'string'"
            :value="String(selected.props[field.name] ?? '')"
            :label="field.name"
            :require-dirty="false"
            :data-testid="`a2ui-inspector-field-${ field.name }`"
            @update:value="setString(field, $event)"
          />

          <LabeledInput
            v-else-if="field.kind === 'number'"
            type="number"
            :value="selected.props[field.name] !== undefined ? String(selected.props[field.name]) : ''"
            :label="field.name"
            :require-dirty="false"
            :data-testid="`a2ui-inspector-field-${ field.name }`"
            @update:value="setNumber(field, $event)"
          />

          <Checkbox
            v-else-if="field.kind === 'boolean'"
            :value="!!selected.props[field.name]"
            :label="field.name"
            :data-testid="`a2ui-inspector-field-${ field.name }`"
            @update:value="setBoolean(field, !!$event)"
          />

          <LabeledSelect
            v-else-if="field.kind === 'enum'"
            :value="String(selected.props[field.name] ?? '')"
            :label="field.name"
            :options="enumOptions(field)"
            :data-testid="`a2ui-inspector-field-${ field.name }`"
            @update:value="setEnum(field, String($event ?? ''))"
          />

          <div
            v-else-if="field.kind === 'stringList'"
            class="string-list"
          >
            <span class="field-label">{{ field.name }}</span>
            <LabeledInput
              v-for="(item, idx) in (Array.isArray(selected.props[field.name]) ? selected.props[field.name] : [])"
              :key="idx"
              :value="String(item)"
              :label="`${ field.name }[${ idx + 1 }]`"
              :require-dirty="false"
              :data-testid="`a2ui-inspector-field-${ field.name }-${ idx }`"
              @update:value="setListItem(field, idx, $event)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.component-inspector {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--border-radius);
  background: var(--body-bg);
}

.inspector-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;

  > div {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }
}

.inspector-body {
  display: grid;
  grid-template-columns: minmax(200px, 260px) 1fr;
  gap: 16px;
}

.outline {
  border-right: 1px solid var(--border);
  padding-right: 12px;
}

.pane-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--muted);
  margin-bottom: 8px;
}

.node-id {
  text-transform: none;
  font-weight: 400;
  margin-left: 6px;
}

.tree {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tree-item {
  padding: 6px 8px;
  border-radius: var(--border-radius);
  cursor: pointer;
  font-size: 13px;

  &:hover {
    background: var(--accent-btn);
  }

  &.selected {
    background: var(--primary);
    color: var(--primary-text);
  }
}

.properties {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.properties-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.node-actions {
  display: flex;
  gap: 6px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.binding-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-label {
  font-size: 12px;
  color: var(--muted);
}

.string-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.note {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
</style>
