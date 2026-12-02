import dashboardCatalog from '../rancher-catalog/dashboard-catalog.json';
import { useA2uiSession, type VueCatalog } from '../a2ui-vue';
import { applyRenderBatch } from '../live/render-batch';

export type JsonObject = Record<string, any>;

export type InspectorFieldKind = 'string' | 'enum' | 'boolean' | 'number' | 'stringList';

export interface InspectorField {
  name: string;
  kind: InspectorFieldKind;
  options?: string[];
  required: boolean;
  description?: string;
}

export interface ComponentTreeNode {
  id: string;
  component: string;
  depth: number;
  label: string;
  parentId?: string;
  childIndex?: number;
  siblingCount?: number;
  props: JsonObject;
  /** Has a static children list, so components can be dropped into it. */
  acceptsChildren: boolean;
  /** Part of a row template (a ChildList template), which drag and drop leaves alone. */
  inTemplate: boolean;
  /** Can be dragged: not the root, not in a template, and listed in its parent's static children. */
  movable: boolean;
}

/** Where a dragged or added component goes: a parent's static children list, at an index. */
export interface DropTarget {
  parentId: string;
  index: number;
}

export type DropPosition = 'before' | 'inside' | 'after';

const SKIP_PROPS = new Set([
  'id',
  'component',
  '@catalogId',
  '@accessibility',
  'children',
  'child',
  'actions',
  'rows',
  'cells',
  'tabs',
  'options',
  'value',
  'action',
]);

// Basic Catalog components are defined in web_core's Zod schemas rather than JSON Schema;
// this small map exposes their editable top-level properties alongside dashboard-catalog.json.
const BASIC_FIELDS: Record<string, InspectorField[]> = {
  Text: [
    {
      name: 'text', kind: 'string', required: true, description: 'Text content.'
    },
    {
      name: 'variant', kind: 'enum', options: ['h1', 'h2', 'h3', 'h4', 'h5', 'body', 'caption'], required: false, description: 'Text style.'
    },
    {
      name: 'weight', kind: 'number', required: false, description: 'Flex weight inside a Row or Column.'
    },
  ],
  Column: [
    {
      name: 'justify', kind: 'enum', options: ['start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch'], required: false
    },
    {
      name: 'align', kind: 'enum', options: ['start', 'center', 'end', 'stretch'], required: false
    },
    {
      name: 'weight', kind: 'number', required: false
    },
  ],
  Row: [
    {
      name: 'justify', kind: 'enum', options: ['start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch'], required: false
    },
    {
      name: 'align', kind: 'enum', options: ['start', 'center', 'end', 'stretch'], required: false
    },
    {
      name: 'weight', kind: 'number', required: false
    },
  ],
  List: [
    {
      name: 'direction', kind: 'enum', options: ['vertical', 'horizontal'], required: false
    },
    {
      name: 'align', kind: 'enum', options: ['start', 'center', 'end', 'stretch'], required: false
    },
    {
      name: 'weight', kind: 'number', required: false
    },
  ],
  Card: [{
    name: 'weight', kind: 'number', required: false
  }],
  Button: [
    {
      name: 'variant', kind: 'enum', options: ['default', 'primary', 'borderless'], required: false
    },
    {
      name: 'weight', kind: 'number', required: false
    },
  ],
  Divider: [{
    name: 'axis', kind: 'enum', options: ['horizontal', 'vertical'], required: false
  }],
};

/** True when a property value is an A2UI dynamic binding (@path or @call) rather than a literal. */
export function isBinding(value: unknown): value is { '@path'?: string; '@call'?: string } {
  return !!value && typeof value === 'object' && !Array.isArray(value) && ('@path' in value || '@call' in value);
}

/** Human-readable label for a binding object, such as "/context/name". */
export function formatBinding(value: { '@path'?: string; '@call'?: string }): string {
  if (typeof value['@path'] === 'string') {
    return value['@path'];
  }
  if (typeof value['@call'] === 'string') {
    return `${ value['@call'] }(…)`;
  }

  return JSON.stringify(value);
}

/**
 * Generates editable inspector fields for a component type from dashboard-catalog.json
 * (or the Basic Catalog descriptor map).
 */
export function fieldsForComponent(componentType: string): InspectorField[] {
  const catalogComponents = (dashboardCatalog as { components?: Record<string, JsonObject> }).components ?? {};
  const schema = catalogComponents[componentType];

  if (!schema) {
    return BASIC_FIELDS[componentType] ?? [];
  }

  const required = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
  const properties: Record<string, JsonObject> = schema.properties ?? {};
  const fields: InspectorField[] = [];

  for (const [name, prop] of Object.entries(properties)) {
    if (SKIP_PROPS.has(name)) {
      continue;
    }

    const ref = typeof prop.$ref === 'string' ? prop.$ref : '';
    const base = {
      name, required: required.has(name), description: typeof prop.description === 'string' ? prop.description : undefined
    };

    if (Array.isArray(prop.enum) && prop.enum.every((v: unknown) => typeof v === 'string')) {
      fields.push({
        ...base, kind: 'enum', options: prop.enum
      });
    } else if (prop.type === 'boolean' || ref.endsWith('/DynamicBoolean')) {
      fields.push({ ...base, kind: 'boolean' });
    } else if (prop.type === 'number' || prop.type === 'integer' || ref.endsWith('/DynamicNumber')) {
      fields.push({ ...base, kind: 'number' });
    } else if (prop.type === 'array' && prop.items?.type === 'string') {
      fields.push({ ...base, kind: 'stringList' });
    } else if (prop.type === 'string' || ref.endsWith('/DynamicString')) {
      fields.push({ ...base, kind: 'string' });
    }
  }

  return fields;
}

function summarizeComponent(comp: JsonObject): string {
  const type = String(comp.component ?? 'Component');
  const candidates = [comp.title, comp.text, comp.metric, comp.kind, comp.name, comp.claim];

  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim();

      return `${ type } · ${ trimmed.length > 28 ? `${ trimmed.slice(0, 27) }…` : trimmed }`;
    }
  }

  return type;
}

/** Walks the surface's components from root into a flat, indented outline for the inspector. */
export function buildComponentTree(messages: readonly unknown[]): ComponentTreeNode[] {
  const byId = new Map<string, JsonObject>();

  for (const message of messages) {
    const list = (message as { updateComponents?: { components?: JsonObject[] } })?.updateComponents?.components;

    if (Array.isArray(list)) {
      for (const comp of list) {
        if (typeof comp?.id === 'string') {
          byId.set(comp.id, comp);
        }
      }
    }
  }

  if (!byId.size) {
    return [];
  }

  const visited = new Set<string>();
  const nodes: ComponentTreeNode[] = [];

  const visit = (id: string, depth: number, parentId?: string, childIndex?: number, siblingCount?: number, inTemplate = false, listed = false) => {
    if (visited.has(id)) {
      return;
    }
    const comp = byId.get(id);

    if (!comp) {
      return;
    }
    visited.add(id);
    nodes.push({
      id,
      component:       String(comp.component ?? 'Component'),
      depth,
      label:           summarizeComponent(comp),
      parentId,
      childIndex,
      siblingCount,
      props:           comp,
      acceptsChildren: Array.isArray(comp.children) && !inTemplate,
      inTemplate,
      movable:         listed && !inTemplate && id !== 'root',
    });

    if (Array.isArray(comp.children)) {
      const ids = comp.children.filter((c: unknown): c is string => typeof c === 'string');

      ids.forEach((childId, index) => visit(childId, depth + 1, id, index, ids.length, inTemplate, true));
    } else if (comp.children && typeof comp.children === 'object' && typeof comp.children.componentId === 'string') {
      visit(comp.children.componentId, depth + 1, id, undefined, undefined, true);
    }

    if (typeof comp.child === 'string') {
      visit(comp.child, depth + 1, id, undefined, undefined, inTemplate);
    }

    if (Array.isArray(comp.actions)) {
      const ids = comp.actions.filter((c: unknown): c is string => typeof c === 'string');

      ids.forEach((childId, index) => visit(childId, depth + 1, id, index, ids.length, inTemplate));
    }
  };

  if (byId.has('root')) {
    visit('root', 0);
  }
  for (const id of byId.keys()) {
    if (!visited.has(id)) {
      visit(id, 0);
    }
  }

  return nodes;
}

function cloneMessages(messages: readonly unknown[]): JsonObject[] {
  return JSON.parse(JSON.stringify(messages));
}

function findLastComponent(messages: JsonObject[], id: string): JsonObject | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const list = messages[i]?.updateComponents?.components;

    if (Array.isArray(list)) {
      const found = list.find((c: JsonObject) => c?.id === id);

      if (found) {
        return found;
      }
    }
  }

  return undefined;
}

/** Returns a new message list with one property updated (or deleted when value is undefined). */
export function updateComponentProp(messages: readonly unknown[], id: string, prop: string, value: unknown): unknown[] {
  const next = cloneMessages(messages);
  const target = findLastComponent(next, id);

  if (!target) {
    return next;
  }

  if (value === undefined) {
    delete target[prop];
  } else {
    target[prop] = value;
  }

  return next;
}

/** Reorders a child inside a parent component's array children list. */
export function moveChildComponent(messages: readonly unknown[], parentId: string, fromIndex: number, toIndex: number): unknown[] {
  const next = cloneMessages(messages);
  const parent = findLastComponent(next, parentId);

  if (!parent || !Array.isArray(parent.children)) {
    return next;
  }
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= parent.children.length || toIndex >= parent.children.length || fromIndex === toIndex) {
    return next;
  }

  const [moved] = parent.children.splice(fromIndex, 1);

  parent.children.splice(toIndex, 0, moved);

  return next;
}

/** Removes a non-root component from its parent's children array and from updateComponents. */
export function removeComponent(messages: readonly unknown[], id: string, parentId?: string): unknown[] {
  if (id === 'root') {
    return cloneMessages(messages);
  }

  const next = cloneMessages(messages);

  if (parentId) {
    const parent = findLastComponent(next, parentId);

    if (parent && Array.isArray(parent.children)) {
      parent.children = parent.children.filter((c: unknown) => c !== id);
    }
  }

  for (const message of next) {
    const list = message?.updateComponents?.components;

    if (Array.isArray(list)) {
      message.updateComponents.components = list.filter((c: JsonObject) => c?.id !== id);
    }
  }

  return next;
}

/** Validates an edited message list against web_core using the host's catalogs. */
export function validateEditedMessages(messages: readonly unknown[], catalogs: readonly VueCatalog[]): string[] {
  const session = useA2uiSession({ catalogs });
  const errors = applyRenderBatch(session, [...messages]);

  return errors.map((e) => `${ e.code }: ${ e.message }`);
}

/** Where a drop on an outline node lands, or undefined when nothing can go there. */
export function dropTargetFor(tree: readonly ComponentTreeNode[], overId: string, position: DropPosition): DropTarget | undefined {
  const over = tree.find((n) => n.id === overId);

  if (!over || over.inTemplate) {
    return undefined;
  }
  if (position === 'inside') {
    return over.acceptsChildren ? { parentId: over.id, index: Array.isArray(over.props.children) ? over.props.children.length : 0 } : undefined;
  }
  const parent = tree.find((n) => n.id === over.parentId);

  if (!parent?.acceptsChildren || over.childIndex === undefined || !over.movable) {
    return undefined;
  }

  return { parentId: parent.id, index: over.childIndex + (position === 'after' ? 1 : 0) };
}

/** True when moving a component to the target keeps the tree a tree. */
export function canMoveTo(tree: readonly ComponentTreeNode[], id: string, target: DropTarget): boolean {
  const node = tree.find((n) => n.id === id);
  const parent = tree.find((n) => n.id === target.parentId);

  if (!node?.movable || !parent?.acceptsChildren) {
    return false;
  }
  // The target can't be the dragged component or anything inside it.
  for (let cursor: ComponentTreeNode | undefined = parent; cursor; cursor = tree.find((n) => n.id === cursor?.parentId)) {
    if (cursor.id === id) {
      return false;
    }
  }

  return true;
}

/** Moves a component from its parent's children to the target, which can be another parent. */
export function moveComponent(messages: readonly unknown[], id: string, target: DropTarget): unknown[] {
  const tree = buildComponentTree(messages);
  const next = cloneMessages(messages);

  if (!canMoveTo(tree, id, target)) {
    return next;
  }
  const node = tree.find((n) => n.id === id) as ComponentTreeNode;
  const from = findLastComponent(next, node.parentId as string);
  const to = findLastComponent(next, target.parentId);

  if (!from || !to) {
    return next;
  }
  const fromIndex = from.children.indexOf(id);
  let index = target.index;

  from.children.splice(fromIndex, 1);
  if (from === to && fromIndex < index) {
    index--;
  }
  to.children.splice(Math.max(0, Math.min(index, to.children.length)), 0, id);

  return next;
}

/** Adds new components, the first being the one placed at the target, next to the target's parent. */
export function insertComponents(messages: readonly unknown[], components: readonly JsonObject[], target: DropTarget): unknown[] {
  const next = cloneMessages(messages);
  const parent = findLastComponent(next, target.parentId);

  if (!parent || !Array.isArray(parent.children) || !components.length) {
    return next;
  }
  const holder = next.find((m) => Array.isArray(m?.updateComponents?.components) && m.updateComponents.components.includes(parent));

  holder?.updateComponents.components.push(...JSON.parse(JSON.stringify(components)));
  parent.children.splice(Math.max(0, Math.min(target.index, parent.children.length)), 0, components[0].id);

  return next;
}

/** Where palette components are added: the workload kind a template is for, or the whole cluster. */
export interface PaletteScope {
  kind?: string;
  clusterWide: boolean;
}

export interface PaletteItem {
  key: string;
  /** Components to add; ids are base names made unique when added, and the first is the one placed. */
  build: (scope: PaletteScope) => JsonObject[];
  /** Only offered where it makes sense. */
  where: 'any' | 'resource' | 'cluster';
  /** For a resource, only these workload kinds (the change timeline needs a Deployment's revisions). */
  kinds?: string[];
}

const ctx = (field: string) => ({ '@path': `/context/${ field }` });
const DASHBOARD_CATALOG_ID = (dashboardCatalog as { catalogId: string }).catalogId;
const dash = (component: JsonObject) => ({ ...component, '@catalogId': DASHBOARD_CATALOG_ID });

/** Building blocks for Compose: layout, and live components bound to /context so they work as templates. */
export const PALETTE: PaletteItem[] = [
  {
    key:   'section',
    where: 'any',
    build: () => [dash({
      id: 'section', component: 'Section', title: 'New section', type: 'secondary', children: []
    })]
  },
  {
    key:   'row',
    where: 'any',
    build: () => [{
      id: 'row', component: 'Row', children: []
    }]
  },
  {
    key:   'text',
    where: 'any',
    build: () => [{
      id: 'text', component: 'Text', text: 'Text', variant: 'body'
    }]
  },
  {
    key:   'status',
    where: 'resource',
    build: () => [dash({
      id: 'status', component: 'ResourceSummary', kind: ctx('kind'), namespace: ctx('namespace'), name: ctx('name')
    })]
  },
  {
    key:   'usage',
    where: 'resource',
    build: () => [
      {
        id: 'usage', component: 'Row', children: ['cpu', 'memory']
      },
      dash({
        id: 'cpu', component: 'UsageSparkline', kind: ctx('kind'), namespace: ctx('namespace'), name: ctx('name'), metric: 'cpu', title: 'CPU', weight: 1
      }),
      dash({
        id: 'memory', component: 'UsageSparkline', kind: ctx('kind'), namespace: ctx('namespace'), name: ctx('name'), metric: 'memory', title: 'Memory', weight: 1
      }),
    ]
  },
  {
    key:   'map',
    where: 'resource',
    build: () => [dash({
      id: 'map', component: 'ResourceMap', kind: ctx('kind'), namespace: ctx('namespace'), name: ctx('name'), title: 'What it is made of'
    })]
  },
  {
    key:   'pods',
    where: 'resource',
    build: () => [
      dash({
        id: 'pods', component: 'Section', title: 'Pods', type: 'secondary', children: ['podsQuery', 'podsTable']
      }),
      dash({
        id: 'podsQuery', component: 'Query', kind: 'Pod', namespace: ctx('namespace'), labelSelector: ctx('podSelector'), rows: { '@path': '/data/podsQuery' }
      }),
      dash({
        id: 'podsTable', component: 'DataTable', columns: ['Pod', 'Ready', 'Restarts', 'Age'], emptyText: 'No pods', children: { componentId: 'podsRow', path: '/data/podsQuery' }
      }),
      dash({
        id: 'podsRow', component: 'TableRow', cells: [{ '@path': 'name' }, { '@path': 'ready' }, { '@path': 'restarts' }, { '@path': 'age' }], highlight: { '@path': 'unhealthy' }
      }),
    ]
  },
  {
    key:   'storageConfig',
    where: 'resource',
    build: () => [
      dash({
        id: 'storageConfig', component: 'Section', title: 'Storage and config', type: 'secondary', children: ['storageConfigQuery', 'storageConfigTable']
      }),
      dash({
        id: 'storageConfigQuery', component: 'Query', kind: 'PersistentVolumeClaim,ConfigMap,Secret', namespace: ctx('namespace'), relatedKind: ctx('kind'), relatedName: ctx('name'), rows: { '@path': '/data/storageConfigQuery' }
      }),
      dash({
        id: 'storageConfigTable', component: 'DataTable', columns: ['Name', 'Kind', 'Status', 'Capacity', 'Used as'], emptyText: 'No volumes, ConfigMaps or Secrets', children: { componentId: 'storageConfigRow', path: '/data/storageConfigQuery' }
      }),
      dash({
        id: 'storageConfigRow', component: 'TableRow', cells: [{ '@path': 'name' }, { '@path': 'kind' }, { '@path': 'status' }, { '@path': 'capacity' }, { '@path': 'usedAs' }], highlight: { '@path': 'unhealthy' }
      }),
    ]
  },
  {
    key:   'volumeMeters',
    where: 'resource',
    build: () => [
      dash({
        id: 'volumes', component: 'Section', title: 'Volumes', type: 'secondary', children: ['volumesQuery', 'volumesList', 'volumesEmpty']
      }),
      dash({
        id: 'volumesQuery', component: 'Query', kind: 'PersistentVolumeClaim', namespace: ctx('namespace'), relatedKind: ctx('kind'), relatedName: ctx('name'), rows: { '@path': '/data/volumesQuery' }
      }),
      {
        id: 'volumesList', component: 'List', children: { componentId: 'volumeMeter', path: '/data/volumesQuery' }
      },
      dash({
        id: 'volumesEmpty', component: 'EmptyState', rows: { '@path': '/data/volumesQuery' }, text: 'No PersistentVolumeClaims: this workload keeps no data across restarts.'
      }),
      dash({
        id: 'volumeMeter', component: 'VolumeUsage', namespace: { '@path': 'namespace' }, claim: { '@path': 'name' }, title: { '@path': 'name' }
      }),
    ]
  },
  {
    key:   'sizing',
    where: 'resource',
    build: () => [
      dash({
        id: 'sizing', component: 'Section', title: 'Right-sizing', type: 'secondary', children: ['sizingNote', 'sizingQuery', 'sizingTable']
      }),
      {
        id: 'sizingNote', component: 'Text', variant: 'caption', text: 'Per pod, from the busiest pod, since this view opened (requests and limits are set per pod, so these are not totals). metrics-server keeps no history, so treat each suggestion as a hint, not a sizing; watch it under real load first.'
      },
      dash({
        id: 'sizingQuery', component: 'Query', kind: 'Sizing', namespace: ctx('namespace'), relatedKind: ctx('kind'), relatedName: ctx('name'), rows: { '@path': '/data/sizingQuery' }
      }),
      dash({
        id: 'sizingTable', component: 'DataTable', columns: ['Container', 'Now (busiest pod)', 'Peak', 'Request / limit per pod', 'Advice'], emptyText: 'No containers', children: { componentId: 'sizingRow', path: '/data/sizingQuery' }
      }),
      dash({
        id: 'sizingRow', component: 'TableRow', cells: [{ '@path': 'label' }, { '@path': 'usage' }, { '@path': 'peak' }, { '@path': 'current' }, { '@path': 'advice' }], highlight: { '@path': 'unhealthy' }, showActions: { '@path': 'canApply' }, actions: ['sizingApply']
      }),
      {
        id:        'sizingApply',
        component: 'Button',
        child:     'sizingApplyLabel',
        action:    {
          event: {
            name:    'review_change',
            context: {
              kind: ctx('kind'), namespace: ctx('namespace'), name: ctx('name'), change: 'resources', container: { '@path': 'container' }, resource: { '@path': 'resource' }, value: { '@path': 'suggested' }
            }
          }
        }
      },
      {
        id: 'sizingApplyLabel', component: 'Text', text: 'Review'
      },
    ]
  },
  {
    key:   'timeline',
    where: 'resource',
    kinds: ['Deployment'],
    build: () => [
      dash({
        id: 'timeline', component: 'Section', title: 'What changed', type: 'secondary', children: ['timelineQuery', 'timelineTable']
      }),
      dash({
        id: 'timelineQuery', component: 'Query', kind: 'Change', namespace: ctx('namespace'), relatedKind: ctx('kind'), relatedName: ctx('name'), rows: { '@path': '/data/timelineQuery' }
      }),
      dash({
        id: 'timelineTable', component: 'DataTable', columns: ['When', 'Change', 'Detail'], emptyText: 'No changes Kubernetes still remembers', children: { componentId: 'timelineRow', path: '/data/timelineQuery' }
      }),
      dash({
        id: 'timelineRow', component: 'TableRow', cells: [{ '@path': 'age' }, { '@path': 'title' }, { '@path': 'detail' }], highlight: { '@path': 'unhealthy' }, showActions: { '@path': 'isRollout' }, actions: ['timelineDiff', 'timelineRollback']
      }),
      {
        id:        'timelineDiff',
        component: 'Button',
        child:     'timelineDiffLabel',
        action:    {
          event: {
            name:    'view_revision_diff',
            context: {
              name: ctx('name'), revision: { '@path': 'revision' }, previousRevision: { '@path': 'previousRevision' }
            }
          }
        }
      },
      {
        id: 'timelineDiffLabel', component: 'Text', text: 'View diff'
      },
      {
        id:        'timelineRollback',
        component: 'Button',
        child:     'timelineRollbackLabel',
        action:    {
          event: {
            name:    'review_rollback',
            context: {
              kind: 'Deployment', namespace: ctx('namespace'), name: ctx('name'), revision: { '@path': 'revision' }
            }
          }
        }
      },
      {
        id: 'timelineRollbackLabel', component: 'Text', text: 'Roll back'
      },
    ]
  },
  {
    key:   'unhealthyWorkloads',
    where: 'cluster',
    build: () => [dash({
      id: 'unhealthyWorkloads', component: 'ResourceList', kind: 'Workload', onlyUnhealthy: true, groupBy: 'namespace', title: 'Unhealthy workloads'
    })]
  },
  {
    key:   'unhealthyPods',
    where: 'cluster',
    build: () => [
      dash({
        id: 'unhealthyPods', component: 'Section', title: 'Unhealthy pods', type: 'secondary', children: ['unhealthyPodsQuery', 'unhealthyPodsTable']
      }),
      dash({
        id: 'unhealthyPodsQuery', component: 'Query', kind: 'Pod', onlyUnhealthy: true, rows: { '@path': '/data/unhealthyPodsQuery' }
      }),
      dash({
        id: 'unhealthyPodsTable', component: 'DataTable', columns: ['Pod', 'Namespace', 'Ready', 'Restarts'], emptyText: 'No unhealthy pods', children: { componentId: 'unhealthyPodsRow', path: '/data/unhealthyPodsQuery' }
      }),
      dash({
        id: 'unhealthyPodsRow', component: 'TableRow', cells: [{ '@path': 'name' }, { '@path': 'namespace' }, { '@path': 'ready' }, { '@path': 'restarts' }], highlight: { '@path': 'unhealthy' }
      }),
    ]
  },
];

/** The palette items that fit a location. */
export function paletteFor(scope: PaletteScope): PaletteItem[] {
  return PALETTE.filter((item) => item.where === 'any' || (scope.clusterWide ? item.where === 'cluster' : item.where === 'resource' && !!scope.kind && (!item.kinds || item.kinds.includes(scope.kind))));
}

/**
 * A palette item's components with ids (and the /data paths their queries write) made unique
 * against the components already in the view.
 */
export function instantiatePaletteItem(item: PaletteItem, scope: PaletteScope, messages: readonly unknown[]): JsonObject[] {
  const taken = new Set(buildComponentTree(messages).map((n) => n.id));

  for (const message of messages) {
    for (const comp of (message as { updateComponents?: { components?: JsonObject[] } })?.updateComponents?.components ?? []) {
      taken.add(String(comp?.id));
    }
  }
  const built = item.build(scope);
  const renamed = new Map<string, string>();

  for (const comp of built) {
    let id = comp.id;

    for (let n = 2; taken.has(id); n++) {
      id = `${ comp.id }${ n }`;
    }
    taken.add(id);
    renamed.set(comp.id, id);
  }
  const rename = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return renamed.get(value) ?? value;
    }

    return value;
  };

  return built.map((comp) => {
    const out: JsonObject = { ...comp, id: renamed.get(comp.id) };

    if (Array.isArray(comp.children)) {
      out.children = comp.children.map(rename);
    } else if (comp.children?.componentId) {
      // A row template reads the rows its Query writes, under the Query's new id.
      const source = String(comp.children.path).replace('/data/', '');

      out.children = { componentId: rename(comp.children.componentId), path: `/data/${ renamed.get(source) ?? source }` };
    }
    if (Array.isArray(comp.actions)) {
      out.actions = comp.actions.map(rename);
    }
    if (typeof comp.child === 'string') {
      out.child = rename(comp.child);
    }
    if (comp.component === 'Query' && comp.rows?.['@path']) {
      out.rows = { '@path': `/data/${ out.id }` };
    } else if (typeof comp.rows?.['@path'] === 'string') {
      // An EmptyState watches its Query's rows, under the Query's new id.
      const source = comp.rows['@path'].replace('/data/', '');

      out.rows = { '@path': `/data/${ renamed.get(source) ?? source }` };
    }

    return out;
  });
}

