import {
  browserDrafts, CLUSTER_VIEWS_NAMESPACE, createSavedViews, savedViewsVersion, type DraftStore, type SavedView
} from '../saved-views';
import type { ClusterClient } from '../cluster-client';

function makeClient(): jest.Mocked<ClusterClient> {
  return {
    get: jest.fn().mockResolvedValue({ data: [] }), patch: jest.fn(), post: jest.fn().mockResolvedValue({ metadata: { name: 'a2ui-view-pub01' } }), logs: jest.fn(), delete: jest.fn(), podMetrics: jest.fn(), nodeStats: jest.fn()
  };
}

function memoryDrafts(): DraftStore & { items: SavedView[] } {
  const store = {
    items: [] as SavedView[],
    read:  () => store.items.map((d) => ({ ...d, draft: true })),
    write: (drafts: SavedView[]) => {
      store.items = drafts;
    },
  };

  return store;
}

const template = {
  namespace: 'a2ui-demo', title: 'What this app is made of', source: 'Investigate tab', messages: [{ version: '1.0' }], pins: { template: { type: 'apps.deployment' } }
};

describe('saved view drafts', () => {
  let client: jest.Mocked<ClusterClient>;
  let drafts: ReturnType<typeof memoryDrafts>;

  beforeEach(() => {
    client = makeClient();
    drafts = memoryDrafts();
  });

  it('keeps a draft out of the cluster', () => {
    createSavedViews(client, drafts).saveDraft(template);

    expect(client.post.mock.calls).toStrictEqual([]);
  });

  it('places a draft where it would be published', () => {
    const draft = createSavedViews(client, drafts).saveDraft(template);

    expect({
      draft: draft.draft, namespace: draft.namespace, about: draft.aboutNamespace
    }).toStrictEqual({
      draft: true, namespace: CLUSTER_VIEWS_NAMESPACE, about: 'a2ui-demo'
    });
  });

  it('lists the author\'s draft where it is pinned', async() => {
    const views = createSavedViews(client, drafts);

    views.saveDraft(template);

    expect((await views.listTemplatesFor('apps.deployment')).map((v) => v.title)).toStrictEqual(['What this app is made of']);
  });

  it('leaves a draft out of other placements', async() => {
    const views = createSavedViews(client, drafts);

    views.saveDraft(template);

    expect(await views.listTemplatesFor('apps.statefulset')).toStrictEqual([]);
  });

  it('publishes a draft as a ConfigMap with its pins and drops the draft', async() => {
    const views = createSavedViews(client, drafts);
    const draft = views.saveDraft(template);
    const published = await views.publish(draft);

    expect({
      id: published.id, draft: published.draft, namespace: client.post.mock.calls[0]?.[1]?.metadata?.namespace, label: client.post.mock.calls[0]?.[1]?.metadata?.labels?.['a2ui.rancher.io/template-type'], left: drafts.items
    }).toStrictEqual({
      id: 'a2ui-view-pub01', draft: undefined, namespace: CLUSTER_VIEWS_NAMESPACE, label: 'apps.deployment', left: []
    });
  });

  it('keeps the draft when publishing fails', async() => {
    client.post.mockRejectedValue(new Error('forbidden'));
    const views = createSavedViews(client, drafts);
    const draft = views.saveDraft(template);

    await expect(views.publish(draft)).rejects.toThrow('forbidden');
    expect(drafts.items).toHaveLength(1);
  });

  it('discards a draft without touching the cluster', async() => {
    const views = createSavedViews(client, drafts);
    const draft = views.saveDraft(template);

    await views.remove(draft);

    expect({ deletes: client.delete.mock.calls, left: drafts.items }).toStrictEqual({ deletes: [], left: [] });
  });

  it('rejects a draft with conflicting pins like a published view', () => {
    expect(() => createSavedViews(client, drafts).saveDraft({ ...template, pins: { template: { type: 'apps.deployment' }, clusterDashboard: true } })).toThrow('a template stands alone');
  });

  it('signals every change so pages can reload', async() => {
    const views = createSavedViews(client, drafts);
    const before = savedViewsVersion.value;
    const draft = views.saveDraft(template);

    await views.publish(draft);

    expect(savedViewsVersion.value - before).toBeGreaterThanOrEqual(2);
  });
});

describe('browserDrafts', () => {
  const draft = (id: string): SavedView => ({
    id, namespace: 'a2ui-demo', aboutNamespace: 'a2ui-demo', title: id, createdAt: '', source: '', messages: [], pins: {}
  });

  beforeEach(() => window.localStorage.clear());

  it('round-trips drafts through storage and marks them as drafts', () => {
    const store = browserDrafts(() => 'local://u-admin', window.localStorage);

    store.write([draft('draft-1')]);

    expect(store.read().map((d) => ({ id: d.id, draft: d.draft }))).toStrictEqual([{ id: 'draft-1', draft: true }]);
  });

  it('keeps each Rancher user\'s drafts apart in the same browser', () => {
    browserDrafts(() => 'local://u-admin', window.localStorage).write([draft('admins')]);

    expect(browserDrafts(() => 'local://u-test1234', window.localStorage).read()).toStrictEqual([]);
  });

  it('has no drafts without a signed-in user', () => {
    window.localStorage.setItem('a2ui-demo.drafts.v2:', JSON.stringify([draft('orphan')]));

    expect(browserDrafts(() => undefined, window.localStorage).read()).toStrictEqual([]);
  });

  it('refuses to save a draft without a signed-in user', () => {
    expect(() => browserDrafts(() => undefined, window.localStorage).write([draft('x')])).toThrow('sign in');
  });

  it('drops the old list that every user of the browser shared', () => {
    window.localStorage.setItem('a2ui-demo.drafts.v1', JSON.stringify([draft('leaked')]));
    browserDrafts(() => 'local://u-test1234', window.localStorage);

    expect(window.localStorage.getItem('a2ui-demo.drafts.v1')).toBeNull();
  });

  it('ignores corrupt storage', () => {
    window.localStorage.setItem('a2ui-demo.drafts.v2:local://u-admin', '{not json');

    expect(browserDrafts(() => 'local://u-admin', window.localStorage).read()).toStrictEqual([]);
  });
});

describe('saved views without a draft store', () => {
  it('lists no drafts and refuses to save one', () => {
    expect(() => createSavedViews(makeClient()).saveDraft(template)).toThrow('not available');
  });
});

describe('card and panel placements', () => {
  it('stores a card for a workload type with the shared views', () => {
    const draft = createSavedViews(makeClient(), memoryDrafts()).saveDraft({ ...template, pins: { card: { type: 'apps.deployment' } } });

    expect({ namespace: draft.namespace, pins: draft.pins }).toStrictEqual({ namespace: CLUSTER_VIEWS_NAMESPACE, pins: { card: { type: 'apps.deployment' } } });
  });

  it('lists cards only for their type', async() => {
    const views = createSavedViews(makeClient(), memoryDrafts());

    views.saveDraft({ ...template, pins: { card: { type: 'apps.deployment' } } });

    expect({ deployment: (await views.listCardsFor('apps.deployment')).length, statefulset: (await views.listCardsFor('apps.statefulset')).length }).toStrictEqual({ deployment: 1, statefulset: 0 });
  });

  it('lists panels for their list', async() => {
    const views = createSavedViews(makeClient(), memoryDrafts());

    views.saveDraft({ ...template, pins: { panel: { list: 'workload' } } });

    expect((await views.listPanelsFor('workload')).map((v) => v.pins.panel)).toStrictEqual([{ list: 'workload' }]);
  });

  it('allows only one placement per view', () => {
    expect(() => createSavedViews(makeClient(), memoryDrafts()).saveDraft({ ...template, pins: { card: { type: 'apps.deployment' }, panel: { list: 'workload' } } })).toThrow('one placement');
  });

  it('publishes a card with its label', async() => {
    const client = makeClient();
    const views = createSavedViews(client, memoryDrafts());

    await views.publish(views.saveDraft({ ...template, pins: { card: { type: 'apps.deployment' } } }));

    expect(client.post.mock.calls[0]?.[1]?.metadata?.labels?.['a2ui.rancher.io/card-type']).toBe('apps.deployment');
  });
});

describe('editing a draft', () => {
  let client: jest.Mocked<ClusterClient>;
  let drafts: ReturnType<typeof memoryDrafts>;

  beforeEach(() => {
    client = makeClient();
    drafts = memoryDrafts();
  });

  it('finds one of the author\'s drafts by id', () => {
    const views = createSavedViews(makeClient(), drafts);
    const draft = views.saveDraft(template);

    expect(views.getDraft(draft.id)?.title).toBe('What this app is made of');
  });

  it('updates a draft in place, keeping its id', () => {
    const views = createSavedViews(makeClient(), drafts);
    const draft = views.saveDraft(template);

    views.updateDraft(draft.id, {
      ...template, title: 'App map', messages: [{ version: '1.0', createSurface: {} }]
    });

    expect(drafts.items.map((d) => ({
      id: d.id, title: d.title, messages: d.messages
    }))).toStrictEqual([{
      id: draft.id, title: 'App map', messages: [{ version: '1.0', createSurface: {} }]
    }]);
  });

  it('leaves other drafts alone when updating one', () => {
    const views = createSavedViews(makeClient(), drafts);
    const first = views.saveDraft(template);

    views.saveDraft({ ...template, title: 'Second' });
    views.updateDraft(first.id, { ...template, title: 'Renamed' });

    expect(drafts.items.map((d) => d.title)).toStrictEqual(['Second', 'Renamed']);
  });

  it('refuses to update a draft that is gone', () => {
    expect(() => createSavedViews(makeClient(), drafts).updateDraft('draft-gone', template)).toThrow('no longer in this browser');
  });

  it('keeps an updated draft out of the cluster', () => {
    const views = createSavedViews(client, drafts);

    views.updateDraft(views.saveDraft(template).id, { ...template, title: 'Renamed' });

    expect(client.post.mock.calls).toStrictEqual([]);
  });
});
