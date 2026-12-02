import { dashboardVueCatalog, rancherVueCatalog } from '../../rancher-catalog';
import {
  buildComponentTree,
  canMoveTo,
  dropTargetFor,
  insertComponents,
  instantiatePaletteItem,
  moveComponent,
  PALETTE,
  paletteFor,
  validateEditedMessages,
  type JsonObject,
  type PaletteScope,
} from '../compose-inspector';

const CATALOGS = [rancherVueCatalog, dashboardVueCatalog];
const resourceScope: PaletteScope = { kind: 'Deployment', clusterWide: false };
const clusterScope: PaletteScope = { clusterWide: true };

// root (Section) → [intro (Text), row (Row → [a, b]), tbl (DataTable over a row template)]
function view(): unknown[] {
  return [
    { version: '1.0', createSurface: { surfaceId: 's', catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } },
    {
      version:          '1.0',
      updateComponents: {
        surfaceId:  's',
        components: [
          {
            id: 'root', component: 'Column', children: ['intro', 'row', 'tbl']
          },
          {
            id: 'intro', component: 'Text', text: 'Intro'
          },
          {
            id: 'row', component: 'Row', children: ['a', 'b']
          },
          {
            id: 'a', component: 'Text', text: 'A'
          },
          {
            id: 'b', component: 'Text', text: 'B'
          },
          {
            id: 'tbl', component: 'DataTable', '@catalogId': dashboardVueCatalog.id, columns: ['Name'], children: { componentId: 'tr', path: '/data/rows' }
          },
          {
            id: 'tr', component: 'TableRow', '@catalogId': dashboardVueCatalog.id, cells: [{ '@path': 'name' }]
          },
        ],
      },
    },
  ];
}

const childrenOf = (messages: unknown[], id: string) => buildComponentTree(messages).find((n) => n.id === id)?.props.children;

describe('outline drag targets', () => {
  it('marks static containers as accepting drops', () => {
    const tree = buildComponentTree(view());

    expect(tree.filter((n) => n.acceptsChildren).map((n) => n.id)).toStrictEqual(['root', 'row']);
  });

  it('keeps row template components out of drag and drop', () => {
    const tree = buildComponentTree(view());

    expect(tree.filter((n) => n.inTemplate).map((n) => n.id)).toStrictEqual(['tr']);
  });

  it('lets only listed, non-root, non-template components move', () => {
    const tree = buildComponentTree(view());

    expect(tree.filter((n) => n.movable).map((n) => n.id)).toStrictEqual(['intro', 'row', 'a', 'b', 'tbl']);
  });

  it.each([
    ['before', { parentId: 'row', index: 1 }],
    ['after', { parentId: 'row', index: 2 }],
    ['inside', undefined],
  ] as const)('drops %s a leaf in a row', (position, expected) => {
    expect(dropTargetFor(buildComponentTree(view()), 'b', position)).toStrictEqual(expected);
  });

  it('drops inside a container at its end', () => {
    expect(dropTargetFor(buildComponentTree(view()), 'row', 'inside')).toStrictEqual({ parentId: 'row', index: 2 });
  });

  it('has no place before the root', () => {
    expect(dropTargetFor(buildComponentTree(view()), 'root', 'before')).toBeUndefined();
  });

  it('has no place in a row template', () => {
    expect(dropTargetFor(buildComponentTree(view()), 'tr', 'after')).toBeUndefined();
  });

  it('refuses to move a container into itself', () => {
    expect(canMoveTo(buildComponentTree(view()), 'row', { parentId: 'row', index: 0 })).toBe(false);
  });

  it('refuses to move the root', () => {
    expect(canMoveTo(buildComponentTree(view()), 'root', { parentId: 'row', index: 0 })).toBe(false);
  });
});

describe('moveComponent', () => {
  it('moves a component into another container', () => {
    const next = moveComponent(view(), 'intro', { parentId: 'row', index: 1 });

    expect({ root: childrenOf(next, 'root'), row: childrenOf(next, 'row') }).toStrictEqual({ root: ['row', 'tbl'], row: ['a', 'intro', 'b'] });
  });

  it('moves a component out of a container', () => {
    const next = moveComponent(view(), 'a', { parentId: 'root', index: 0 });

    expect({ root: childrenOf(next, 'root'), row: childrenOf(next, 'row') }).toStrictEqual({ root: ['a', 'intro', 'row', 'tbl'], row: ['b'] });
  });

  it('moves a component down within its parent', () => {
    expect(childrenOf(moveComponent(view(), 'intro', { parentId: 'root', index: 3 }), 'root')).toStrictEqual(['row', 'tbl', 'intro']);
  });

  it('leaves the view unchanged for a move into itself', () => {
    expect(childrenOf(moveComponent(view(), 'row', { parentId: 'row', index: 0 }), 'row')).toStrictEqual(['a', 'b']);
  });

  it('does not change the original messages', () => {
    const original = view();

    moveComponent(original, 'intro', { parentId: 'row', index: 0 });

    expect(childrenOf(original, 'root')).toStrictEqual(['intro', 'row', 'tbl']);
  });

  it('keeps the moved view valid', () => {
    expect(validateEditedMessages(moveComponent(view(), 'tbl', { parentId: 'row', index: 0 }), CATALOGS)).toStrictEqual([]);
  });
});

describe('palette', () => {
  it('offers layout and live resource components for a workload template', () => {
    expect(paletteFor(resourceScope).map((i) => i.key)).toStrictEqual(['section', 'row', 'text', 'status', 'usage', 'map', 'pods', 'storageConfig', 'volumeMeters', 'sizing', 'timeline']);
  });

  it('offers layout and cluster-wide components for the whole cluster', () => {
    expect(paletteFor(clusterScope).map((i) => i.key)).toStrictEqual(['section', 'row', 'text', 'unhealthyWorkloads', 'unhealthyPods']);
  });

  it('gives added components ids that are not taken', () => {
    const text = PALETTE.find((i) => i.key === 'text') as (typeof PALETTE)[number];
    const once = insertComponents(view(), instantiatePaletteItem(text, resourceScope, view()), { parentId: 'root', index: 0 });

    expect(instantiatePaletteItem(text, resourceScope, once).map((c) => c.id)).toStrictEqual(['text2']);
  });

  it('points a renamed table template at its renamed query', () => {
    const pods = PALETTE.find((i) => i.key === 'pods') as (typeof PALETTE)[number];
    const once = insertComponents(view(), instantiatePaletteItem(pods, resourceScope, view()), { parentId: 'root', index: 0 });
    const again = instantiatePaletteItem(pods, resourceScope, once);
    const byId = Object.fromEntries(again.map((c) => [c.id, c]));

    expect({ rows: byId.podsQuery2?.rows, table: byId.podsTable2?.children }).toStrictEqual({ rows: { '@path': '/data/podsQuery2' }, table: { componentId: 'podsRow2', path: '/data/podsQuery2' } });
  });

  it('binds live components to the page\'s resource, never a sample', () => {
    const status = PALETTE.find((i) => i.key === 'status') as (typeof PALETTE)[number];

    expect(instantiatePaletteItem(status, resourceScope, view())[0]).toMatchObject({ name: { '@path': '/context/name' }, namespace: { '@path': '/context/namespace' } });
  });

  it('places an added component at the target', () => {
    const text = PALETTE.find((i) => i.key === 'text') as (typeof PALETTE)[number];

    expect(childrenOf(insertComponents(view(), instantiatePaletteItem(text, resourceScope, view()), { parentId: 'row', index: 1 }), 'row')).toStrictEqual(['a', 'text', 'b']);
  });

  it.each(PALETTE.map((item) => [item.key, item]))('adds a valid %s', (_, item) => {
    const scope = item.where === 'cluster' ? clusterScope : resourceScope;
    const added: JsonObject[] = instantiatePaletteItem(item, scope, view());

    expect(validateEditedMessages(insertComponents(view(), added, { parentId: 'root', index: 0 }), CATALOGS)).toStrictEqual([]);
  });

  it('points a renamed empty state at its renamed query', () => {
    const meters = PALETTE.find((i) => i.key === 'volumeMeters') as (typeof PALETTE)[number];
    const once = insertComponents(view(), instantiatePaletteItem(meters, resourceScope, view()), { parentId: 'root', index: 0 });
    const byId = Object.fromEntries(instantiatePaletteItem(meters, resourceScope, once).map((c) => [c.id, c]));

    expect(byId.volumesEmpty2?.rows).toStrictEqual({ '@path': '/data/volumesQuery2' });
  });

  it('offers the change timeline only for Deployments, which keep revisions', () => {
    expect(paletteFor({ kind: 'StatefulSet', clusterWide: false }).map((i) => i.key)).not.toContain('timeline');
  });

  it('renames a timeline row\'s buttons and their labels together', () => {
    const timeline = PALETTE.find((i) => i.key === 'timeline') as (typeof PALETTE)[number];
    const once = insertComponents(view(), instantiatePaletteItem(timeline, resourceScope, view()), { parentId: 'root', index: 0 });
    const byId = Object.fromEntries(instantiatePaletteItem(timeline, resourceScope, once).map((c) => [c.id, c]));

    expect({ actions: byId.timelineRow2?.actions, label: byId.timelineDiff2?.child }).toStrictEqual({ actions: ['timelineDiff2', 'timelineRollback2'], label: 'timelineDiffLabel2' });
  });
});

