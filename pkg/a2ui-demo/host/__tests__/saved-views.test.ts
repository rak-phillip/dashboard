import { createSavedViews, VIEW_LABEL } from '../saved-views';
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
        id:        'a2ui-view-new',
        namespace: 'a2ui-demo',
        title:     'Newer',
        prompt:    undefined,
        createdAt: '2026-12-01T11:00:00.000Z',
        source:    'Liz',
        messages:  [{ createSurface: { surfaceId: 's2' } }],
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
});
