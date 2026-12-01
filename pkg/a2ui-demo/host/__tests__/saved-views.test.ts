import { CLUSTER_VIEWS_NAMESPACE, createSavedViews, PIN_LABELS, VIEW_LABEL } from '../saved-views';
import type { ClusterClient } from '../cluster-client';

function makeClient(): jest.Mocked<ClusterClient> {
  return {
    get:    jest.fn(),
    patch:  jest.fn(),
    post:   jest.fn(),
    logs:   jest.fn(),
    delete: jest.fn(),
  };
}

describe('createSavedViews', () => {
  let client: jest.Mocked<ClusterClient>;

  beforeEach(() => {
    client = makeClient();
  });

  describe('save', () => {
    it('creates a labeled ConfigMap with generateName and returns the saved view', async() => {
      client.post.mockResolvedValue({ metadata: { name: 'a2ui-view-abc12' } });
      const views = createSavedViews(client);

      const saved = await views.save({
        namespace: 'a2ui-demo',
        title:     'Namespace health',
        prompt:    'What is unhealthy?',
        source:    'demo page',
        messages:  [{ createSurface: { surfaceId: 's1' } }],
      });

      expect(saved.id).toBe('a2ui-view-abc12');
      expect(saved.namespace).toBe('a2ui-demo');
      expect(saved.title).toBe('Namespace health');
      expect(saved.prompt).toBe('What is unhealthy?');
      expect(saved.source).toBe('demo page');
      expect(saved.messages).toStrictEqual([{ createSurface: { surfaceId: 's1' } }]);
      expect(client.post).toHaveBeenCalledWith(
        'configmap',
        expect.objectContaining({
          apiVersion: 'v1',
          kind:       'ConfigMap',
          metadata:   {
            generateName: 'a2ui-view-',
            namespace:    'a2ui-demo',
            labels:       { [VIEW_LABEL]: 'true', 'a2ui.rancher.io/created-by': 'a2ui-demo' },
            annotations:  { 'a2ui.rancher.io/title': 'Namespace health' },
          },
          data: { 'view.json': expect.any(String) },
        }),
        { dryRun: false },
      );
    });

    it('rejects a view larger than 512 KB without calling the cluster', async() => {
      const views = createSavedViews(client);
      const huge = 'x'.repeat(520 * 1024);

      await expect(views.save({
        namespace: 'a2ui-demo',
        title:     'Too big',
        source:    'demo page',
        messages:  [{ text: huge }],
      })).rejects.toThrow('over the 512 KB limit');
      expect(client.post).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('queries Steve with bracket notation for the dotted label key', async() => {
      client.get.mockResolvedValue({ data: [] });
      const views = createSavedViews(client);

      await views.list('a2ui-demo');

      expect(client.get).toHaveBeenCalledWith(
        'configmap',
        `a2ui-demo?filter=${ encodeURIComponent(`metadata.labels[${ VIEW_LABEL }]=true`) }`,
      );
    });

    it('parses valid saved views and sorts newest first', async() => {
      client.get.mockResolvedValue({
        data: [
          {
            metadata: {
              name:      'a2ui-view-old',
              namespace: 'a2ui-demo',
              labels:    { [VIEW_LABEL]: 'true' },
            },
            data: {
              'view.json': JSON.stringify({
                title:     'Older',
                prompt:    'First prompt',
                createdAt: '2026-12-01T10:00:00.000Z',
                source:    'demo page',
                messages:  [{ createSurface: { surfaceId: 's1' } }],
              }),
            },
          },
          {
            metadata: {
              name:      'a2ui-view-new',
              namespace: 'a2ui-demo',
              labels:    { [VIEW_LABEL]: 'true' },
            },
            data: {
              'view.json': JSON.stringify({
                title:     'Newer',
                createdAt: '2026-12-01T11:00:00.000Z',
                source:    'Liz',
                messages:  [{ createSurface: { surfaceId: 's2' } }],
              }),
            },
          },
        ],
      });

      const list = await createSavedViews(client).list('a2ui-demo');

      expect(list.map((v) => v.id)).toStrictEqual(['a2ui-view-new', 'a2ui-view-old']);
      expect(list[0]).toStrictEqual({
        id:             'a2ui-view-new',
        namespace:      'a2ui-demo',
        aboutNamespace: 'a2ui-demo',
        title:          'Newer',
        prompt:         undefined,
        createdAt:      '2026-12-01T11:00:00.000Z',
        source:         'Liz',
        messages:       [{ createSurface: { surfaceId: 's2' } }],
        pins:           { clusterDashboard: undefined, resource: undefined },
      });
    });

    it('filters out unlabeled maps, wrong namespaces, invalid JSON and non-array messages', async() => {
      client.get.mockResolvedValue({
        data: [
          {
            metadata: {
              name: 'unlabeled', namespace: 'a2ui-demo', labels: {}
            },
            data: { 'view.json': JSON.stringify({ title: 'No', messages: [] }) },
          },
          {
            metadata: {
              name: 'other-ns', namespace: 'default', labels: { [VIEW_LABEL]: 'true' }
            },
            data: { 'view.json': JSON.stringify({ title: 'Other', messages: [] }) },
          },
          {
            metadata: {
              name: 'bad-json', namespace: 'a2ui-demo', labels: { [VIEW_LABEL]: 'true' }
            },
            data: { 'view.json': '{not json' },
          },
          {
            metadata: {
              name: 'bad-shape', namespace: 'a2ui-demo', labels: { [VIEW_LABEL]: 'true' }
            },
            data: { 'view.json': JSON.stringify({ title: 'Missing messages' }) },
          },
          {
            metadata: {
              name: 'valid', namespace: 'a2ui-demo', labels: { [VIEW_LABEL]: 'true' }
            },
            data: { 'view.json': JSON.stringify({ messages: [] }) },
          },
        ],
      });

      const list = await createSavedViews(client).list('a2ui-demo');

      expect(list.map((v) => v.id)).toStrictEqual(['valid']);
    });
  });

  describe('remove', () => {
    it('deletes the ConfigMap by namespace and name', async() => {
      client.delete.mockResolvedValue({});
      const views = createSavedViews(client);

      await views.remove({ id: 'a2ui-view-abc12', namespace: 'a2ui-demo' });

      expect(client.delete).toHaveBeenCalledWith('configmap', 'a2ui-demo/a2ui-view-abc12');
    });
  });

  describe('pins', () => {
    const base = {
      namespace: 'a2ui-demo', title: 'Unhealthy', source: 'demo page', messages: [{ createSurface: { surfaceId: 's1' } }]
    };
    const notFound = Object.assign(new Error('not found'), { _status: 404 });

    it('stores a view pinned to the cluster dashboard in the shared namespace, creating it first', async() => {
      client.get.mockRejectedValue(notFound);
      client.post.mockResolvedValue({ metadata: { name: 'a2ui-view-x' } });

      const saved = await createSavedViews(client).save({ ...base, pins: { clusterDashboard: true } });
      const [[nsType, nsManifest], [mapType, map]] = client.post.mock.calls;

      expect({
        nsType, ns: nsManifest.metadata.name, mapType, mapNamespace: map.metadata.namespace, pinned: map.metadata.labels[PIN_LABELS.clusterDashboard], about: JSON.parse(map.data['view.json']).aboutNamespace, saved: [saved.namespace, saved.aboutNamespace]
      }).toStrictEqual({
        nsType: 'namespace', ns: CLUSTER_VIEWS_NAMESPACE, mapType: 'configmap', mapNamespace: CLUSTER_VIEWS_NAMESPACE, pinned: 'true', about: 'a2ui-demo', saved: [CLUSTER_VIEWS_NAMESPACE, 'a2ui-demo']
      });
    });

    it('does not create the shared namespace when it exists', async() => {
      client.get.mockResolvedValue({ metadata: { name: CLUSTER_VIEWS_NAMESPACE } });
      client.post.mockResolvedValue({ metadata: { name: 'a2ui-view-x' } });

      await createSavedViews(client).save({ ...base, pins: { clusterDashboard: true } });

      expect(client.post.mock.calls.map(([type]) => type)).toStrictEqual(['configmap']);
    });

    it('labels a view pinned to a resource and keeps it in that namespace', async() => {
      client.post.mockResolvedValue({ metadata: { name: 'a2ui-view-x' } });

      await createSavedViews(client).save({ ...base, pins: { resource: { type: 'apps.deployment', name: 'checkout' } } });
      const map = client.post.mock.calls[0][1];

      expect({
        ns: map.metadata.namespace, type: map.metadata.labels[PIN_LABELS.resourceType], name: map.metadata.labels[PIN_LABELS.resourceName]
      }).toStrictEqual({
        ns: 'a2ui-demo', type: 'apps.deployment', name: 'checkout'
      });
    });

    it.each([
      ['both placements', { clusterDashboard: true, resource: { type: 'apps.deployment', name: 'checkout' } }],
      ['an invalid resource name', { resource: { type: 'apps.deployment', name: 'not a name' } }],
    ])('rejects %p without writing', async(_, pins) => {
      await expect(createSavedViews(client).save({ ...base, pins })).rejects.toThrow('pinned to a resource');
      expect(client.post.mock.calls).toStrictEqual([]);
    });

    it('lists cluster dashboard pins from the shared namespace by label', async() => {
      client.get.mockResolvedValue({ data: [] });

      await createSavedViews(client).listPinnedToClusterDashboard();

      expect(client.get).toHaveBeenCalledWith('configmap', `${ CLUSTER_VIEWS_NAMESPACE }?filter=${ encodeURIComponent(`metadata.labels[${ VIEW_LABEL }]=true`) }&filter=${ encodeURIComponent(`metadata.labels[${ PIN_LABELS.clusterDashboard }]=true`) }`);
    });

    it('lists resource pins by type and name', async() => {
      client.get.mockResolvedValue({ data: [] });

      await createSavedViews(client).listPinnedTo('a2ui-demo', { type: 'apps.deployment', name: 'checkout' });

      expect(client.get.mock.calls[0][1]).toStrictEqual(`a2ui-demo?filter=${ encodeURIComponent(`metadata.labels[${ VIEW_LABEL }]=true`) }&filter=${ encodeURIComponent(`metadata.labels[${ PIN_LABELS.resourceType }]=apps.deployment`) }&filter=${ encodeURIComponent(`metadata.labels[${ PIN_LABELS.resourceName }]=checkout`) }`);
    });

    it('stores a template in the shared namespace, labeled with its type', async() => {
      client.get.mockResolvedValue({ metadata: { name: CLUSTER_VIEWS_NAMESPACE } });
      client.post.mockResolvedValue({ metadata: { name: 'a2ui-view-t' } });

      await createSavedViews(client).save({ ...base, pins: { template: { type: 'apps.deployment' } } });
      const map = client.post.mock.calls[0][1];

      expect({ ns: map.metadata.namespace, type: map.metadata.labels[PIN_LABELS.templateType] }).toStrictEqual({ ns: CLUSTER_VIEWS_NAMESPACE, type: 'apps.deployment' });
    });

    it('rejects a template combined with another placement', async() => {
      await expect(createSavedViews(client).save({ ...base, pins: { template: { type: 'apps.deployment' }, clusterDashboard: true } })).rejects.toThrow('template stands alone');
      expect(client.post.mock.calls).toStrictEqual([]);
    });

    it('lists templates for a type from the shared namespace', async() => {
      client.get.mockResolvedValue({ data: [] });

      await createSavedViews(client).listTemplatesFor('apps.deployment');

      expect(client.get.mock.calls[0][1]).toStrictEqual(`${ CLUSTER_VIEWS_NAMESPACE }?filter=${ encodeURIComponent(`metadata.labels[${ VIEW_LABEL }]=true`) }&filter=${ encodeURIComponent(`metadata.labels[${ PIN_LABELS.templateType }]=apps.deployment`) }`);
    });

    it('returns no pins when the shared namespace does not exist yet', async() => {
      client.get.mockRejectedValue(notFound);

      expect(await createSavedViews(client).listPinnedToClusterDashboard()).toStrictEqual([]);
    });

    it('reads pins back from the labels', async() => {
      client.get.mockResolvedValue({
        data: [{
          metadata: {
            name:      'v',
            namespace: 'a2ui-demo',
            labels:    {
              [VIEW_LABEL]: 'true', [PIN_LABELS.resourceType]: 'apps.deployment', [PIN_LABELS.resourceName]: 'checkout'
            }
          },
          data: { 'view.json': JSON.stringify({ title: 'T', messages: [] }) },
        }],
      });

      const [view] = await createSavedViews(client).listPinnedTo('a2ui-demo', { type: 'apps.deployment', name: 'checkout' });

      expect(view.pins).toStrictEqual({ clusterDashboard: undefined, resource: { type: 'apps.deployment', name: 'checkout' } });
    });
  });
});
