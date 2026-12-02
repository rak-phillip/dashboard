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
  canMoveTo,
  dropTargetFor,
  fieldsForComponent,
  insertComponents,
  instantiatePaletteItem,
  moveComponent,
  paletteFor,
  formatBinding,
  isBinding,
  moveChildComponent,
  removeComponent,
  updateComponentProp,
  validateEditedMessages,
  type DropPosition,
  type DropTarget,
  type InspectorField,
  type PaletteItem,
  type PaletteScope,
} from '../host/compose-inspector';

// Schema-generated property inspector + component-tree outline for Compose: lets the author
// rename headings, columns, or filters and reorder/remove components without calling the model.
// Every edit is validated through web_core before updating the preview.
const props = defineProps<{
  messages: readonly unknown[];
  catalogs: readonly VueCatalog[];
  canUndo: boolean;
  /** Which palette components fit where the view goes. */
  scope?: PaletteScope;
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

function commit(next: unknown[]): boolean {
  const errors = validateEditedMessages(next, props.catalogs);

  if (errors.length) {
    validationError.value = errors.join('\n');

    return false;
  }

  validationError.value = undefined;
  emit('update', next);

  return true;
}

// Drag and drop: outline nodes move within or between containers, palette items add components.
// Dropping on the top or bottom of a node puts it before or after; the middle of a container puts it inside.
const palette = computed(() => paletteFor(props.scope ?? { clusterWide: false }));
const dragging = ref<{ moveId?: string; item?: PaletteItem }>();
const dropHint = ref<{ id: string; position: DropPosition }>();

function targetFor(id: string, position: DropPosition): DropTarget | undefined {
  const target = dropTargetFor(tree.value, id, position);

  if (!target || !dragging.value) {
    return undefined;
  }

  return dragging.value.moveId ? (canMoveTo(tree.value, dragging.value.moveId, target) ? target : undefined) : target;
}

function positionFor(event: DragEvent, id: string): DropPosition | undefined {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const ratio = rect.height ? (event.clientY - rect.top) / rect.height : 0.5;
  const preferred: DropPosition = ratio < 0.3 ? 'before' : ratio > 0.7 ? 'after' : 'inside';
  // Fall back so the middle of a leaf, or the edge of the root, still finds a place.
  const order: DropPosition[] = preferred === 'inside' ? ['inside', 'after'] : [preferred, 'inside'];

  return order.find((p) => targetFor(id, p));
}

function startMove(event: DragEvent, id: string) {
  dragging.value = { moveId: id };
  event.dataTransfer?.setData('text/plain', id);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
  }
}

function startAdd(event: DragEvent, item: PaletteItem) {
  dragging.value = { item };
  event.dataTransfer?.setData('text/plain', item.key);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copy';
  }
}

function overNode(event: DragEvent, id: string) {
  const position = dragging.value ? positionFor(event, id) : undefined;

  if (!position) {
    dropHint.value = undefined;

    return;
  }
  event.preventDefault();
  dropHint.value = { id, position };
}

function endDrag() {
  dragging.value = undefined;
  dropHint.value = undefined;
}

function place(target: DropTarget, drag: { moveId?: string; item?: PaletteItem }) {
  if (drag.moveId) {
    if (commit(moveComponent(props.messages, drag.moveId, target))) {
      selectedId.value = drag.moveId;
    }
  } else if (drag.item) {
    const added = instantiatePaletteItem(drag.item, props.scope ?? { clusterWide: false }, props.messages);

    if (commit(insertComponents(props.messages, added, target))) {
      selectedId.value = added[0].id;
    }
  }
}

function dropOnNode(event: DragEvent, id: string) {
  const hint = dropHint.value;
  const drag = dragging.value;
  const target = hint?.id === id ? targetFor(id, hint.position) : undefined;

  event.preventDefault();
  endDrag();
  if (target && drag) {
    place(target, drag);
  }
}

// Pressing a palette item adds it inside the selected container, after the selected component, or at the end of the root.
function addItem(item: PaletteItem) {
  const node = selected.value;
  const target = (node && (dropTargetFor(tree.value, node.id, 'inside') ?? dropTargetFor(tree.value, node.id, 'after'))) ?? dropTargetFor(tree.value, tree.value[0]?.id ?? '', 'inside');

  if (target) {
    place(target, { item });
  }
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

    <div
      v-if="palette.length"
      class="palette"
      data-testid="a2ui-inspector-palette"
    >
      <span class="field-label">{{ t('a2uiDemo.inspector.palette') }}</span>
      <div
        class="palette-items"
        role="group"
        :aria-label="t('a2uiDemo.inspector.palette')"
      >
        <button
          v-for="item in palette"
          :key="item.key"
          type="button"
          class="palette-item"
          draggable="true"
          :data-testid="`a2ui-inspector-palette-${ item.key }`"
          @click="addItem(item)"
          @dragstart="startAdd($event, item)"
          @dragend="endDrag"
        >
          {{ t(`a2uiDemo.inspector.paletteItem.${ item.key }`) }}
        </button>
      </div>
      <span class="note">{{ t('a2uiDemo.inspector.paletteNote') }}</span>
    </div>

    <div class="inspector-body">
      <div class="outline">
        <div class="pane-title">
          {{ t('a2uiDemo.inspector.outline') }}
        </div>
        <p class="note outline-note">
          {{ t('a2uiDemo.inspector.dragNote') }}
        </p>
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
            :class="{ selected: node.id === selectedId, movable: node.movable, [`drop-${ dropHint?.position }`]: dropHint?.id === node.id, dragging: dragging?.moveId === node.id }"
            :draggable="node.movable"
            :aria-selected="node.id === selectedId"
            :style="{ paddingLeft: `${ 8 + node.depth * 14 }px` }"
            :data-testid="`a2ui-inspector-node-${ node.id }`"
            @click="selectedId = node.id; validationError = undefined"
            @keydown.enter.prevent="selectedId = node.id; validationError = undefined"
            @keydown.space.prevent="selectedId = node.id; validationError = undefined"
            @dragstart="startMove($event, node.id)"
            @dragover="overNode($event, node.id)"
            @dragleave="dropHint?.id === node.id && (dropHint = undefined)"
            @drop="dropOnNode($event, node.id)"
            @dragend="endDrag"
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

  &.movable {
    cursor: grab;
  }

  &.dragging {
    opacity: 0.5;
  }

  &.drop-before {
    box-shadow: inset 0 2px 0 var(--primary);
  }

  &.drop-after {
    box-shadow: inset 0 -2px 0 var(--primary);
  }

  &.drop-inside {
    outline: 2px dashed var(--primary);
    outline-offset: -2px;
  }
}

.outline-note {
  margin-bottom: 8px;
}

.palette {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.palette-items {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.palette-item {
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--border-radius);
  background: var(--body-bg);
  color: var(--body-text);
  font-size: 13px;
  cursor: grab;

  &:hover,
  &:focus-visible {
    border-color: var(--primary);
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
