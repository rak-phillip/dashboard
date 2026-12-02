import {
  buildComponentTree,
  fieldsForComponent,
  formatBinding,
  isBinding,
  moveChildComponent,
  removeComponent,
  updateComponentProp,
} from '../compose-inspector';

const sampleMessages = [
  { version: '1.0', createSurface: { surfaceId: 's', catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } },
  {
    version:          '1.0',
    updateComponents: {
      surfaceId:  's',
      components: [
        {
          id: 'root', component: 'Section', title: 'Health', expandable: false, children: ['sum', 'tbl']
        },
        {
          id: 'sum', component: 'ResourceSummary', kind: { '@path': '/context/kind' }, name: { '@path': '/context/name' }, namespace: { '@path': '/context/namespace' }
        },
        {
          id: 'tbl', component: 'DataTable', title: 'Pods', columns: ['Name', 'Status'], children: { componentId: 'row', path: '/data/pods' }
        },
        {
          id: 'row', component: 'TableRow', cells: [{ '@path': 'name' }, { '@path': 'phase' }]
        },
      ],
    },
  },
];

describe('compose-inspector', () => {
  it('generates fields from dashboard-catalog.json and skips structural props', () => {
    const names = fieldsForComponent('DataTable').map((f) => [f.name, f.kind]);

    expect(names).toStrictEqual([
      ['title', 'string'],
      ['columns', 'stringList'],
      ['emptyText', 'string'],
      ['weight', 'number'],
    ]);
  });

  it('extracts enums and booleans from catalog schemas', () => {
    const fields = fieldsForComponent('ResourceList');
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));

    expect({ onlyUnhealthy: byName.onlyUnhealthy?.kind, groupBy: byName.groupBy?.options }).toStrictEqual({
      onlyUnhealthy: 'boolean',
      groupBy:       ['namespace'],
    });
  });

  it('provides fields for Basic catalog components', () => {
    const fields = fieldsForComponent('Text').map((f) => f.name);

    expect(fields).toStrictEqual(['text', 'variant', 'weight']);
  });

  it('builds a depth-ordered component tree including template children', () => {
    const tree = buildComponentTree(sampleMessages).map((n) => ({
      id: n.id, depth: n.depth, parentId: n.parentId, childIndex: n.childIndex
    }));

    expect(tree).toStrictEqual([
      {
        id: 'root', depth: 0, parentId: undefined, childIndex: undefined
      },
      {
        id: 'sum', depth: 1, parentId: 'root', childIndex: 0
      },
      {
        id: 'tbl', depth: 1, parentId: 'root', childIndex: 1
      },
      {
        id: 'row', depth: 2, parentId: 'tbl', childIndex: undefined
      },
    ]);
  });

  it('updates a component property without mutating the original messages', () => {
    const edited = updateComponentProp(sampleMessages, 'tbl', 'columns', ['Pod', 'Phase']);
    const origCols = (sampleMessages[1] as any).updateComponents.components[2].columns;
    const nextCols = (edited[1] as any).updateComponents.components[2].columns;

    expect({ origCols, nextCols }).toStrictEqual({ origCols: ['Name', 'Status'], nextCols: ['Pod', 'Phase'] });
  });

  it('deletes an optional property when updated to undefined', () => {
    const edited = updateComponentProp(sampleMessages, 'root', 'title', undefined);
    const root = (edited[1] as any).updateComponents.components[0];

    expect('title' in root).toBe(false);
  });

  it('moves a child component within its parent children list', () => {
    const edited = moveChildComponent(sampleMessages, 'root', 0, 1);
    const root = (edited[1] as any).updateComponents.components[0];

    expect(root.children).toStrictEqual(['tbl', 'sum']);
  });

  it('removes a non-root component and unlinks it from its parent', () => {
    const edited = removeComponent(sampleMessages, 'sum', 'root');
    const components = (edited[1] as any).updateComponents.components;

    expect({ children: components[0].children, ids: components.map((c: any) => c.id) }).toStrictEqual({
      children: ['tbl'],
      ids:      ['root', 'tbl', 'row'],
    });
  });

  it('refuses to remove the root component', () => {
    const edited = removeComponent(sampleMessages, 'root');
    const ids = (edited[1] as any).updateComponents.components.map((c: any) => c.id);

    expect(ids).toContain('root');
  });

  it('detects and formats @path bindings', () => {
    const binding = { '@path': '/context/name' };

    expect({
      is: isBinding(binding), formatted: formatBinding(binding), plain: isBinding('hello')
    }).toStrictEqual({
      is:        true,
      formatted: '/context/name',
      plain:     false,
    });
  });
});
