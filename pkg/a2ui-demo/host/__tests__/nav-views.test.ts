import {
  A2UI_NAV_GROUP, NAV_NAMESPACES, SAVED_VIEW_ROUTE, refreshSavedViewsNav, startSavedViewsNav, syncSavedViewsNav
} from '../nav-views';
import type { SavedView, SavedViews } from '../saved-views';

function makeStore() {
  const virtualTypes: Record<string, { name: string; [k: string]: unknown }[]> = { explorer: [{ name: 'a2ui-views', label: 'Views' }] };
  const basicTypes: Record<string, Record<string, string>> = { explorer: { 'a2ui-views': A2UI_NAV_GROUP } };
  const commit = jest.fn((mutation: string, payload: any) => {
    if (mutation === 'type-map/virtualType') {
      const list = virtualTypes[payload.product] ?? (virtualTypes[payload.product] = []);
      const idx = list.findIndex((item) => item.name === payload.obj.name);

      if (idx >= 0) {
        list[idx] = payload.obj;
      } else {
        list.push(payload.obj);
      }
    } else if (mutation === 'type-map/basicType') {
      const map = basicTypes[payload.product] ?? (basicTypes[payload.product] = {});

      for (const t of payload.types) {
        map[t] = payload.group;
      }
    }
  });

  return {
    state: { 'type-map': { virtualTypes, basicTypes } },
    commit,
  };
}

const view = (id: string, title: string, namespace = 'a2ui-demo'): SavedView => ({
  id,
  namespace,
  aboutNamespace: namespace,
  pins:           {},
  title,
  createdAt:      '2026-12-01T12:00:00.000Z',
  source:         'demo page',
  messages:       [],
});

describe('syncSavedViewsNav', () => {
  it('registers each saved view under the A2UI Demo group with its own route', () => {
    const store = makeStore();

    syncSavedViewsNav(store as any, [view('v1', 'Namespace health'), view('v2', 'Checkout')]);

    expect(store.state['type-map'].virtualTypes.explorer).toStrictEqual([
      { name: 'a2ui-views', label: 'Views' },
      {
        name:   'a2ui-saved-view:a2ui-demo/v1',
        label:  'Namespace health',
        group:  A2UI_NAV_GROUP,
        weight: 90,
        exact:  true,
        route:  {
          name:   SAVED_VIEW_ROUTE,
          params: {
            product: 'explorer', namespace: 'a2ui-demo', viewId: 'v1'
          },
        },
      },
      {
        name:   'a2ui-saved-view:a2ui-demo/v2',
        label:  'Checkout',
        group:  A2UI_NAV_GROUP,
        weight: 89,
        exact:  true,
        route:  {
          name:   SAVED_VIEW_ROUTE,
          params: {
            product: 'explorer', namespace: 'a2ui-demo', viewId: 'v2'
          },
        },
      },
    ]);
    expect(store.state['type-map'].basicTypes.explorer).toStrictEqual({
      'a2ui-views':                   A2UI_NAV_GROUP,
      'a2ui-saved-view:a2ui-demo/v1': A2UI_NAV_GROUP,
      'a2ui-saved-view:a2ui-demo/v2': A2UI_NAV_GROUP,
    });
  });

  it('prunes removed saved views without touching static nav entries', () => {
    const store = makeStore();

    syncSavedViewsNav(store as any, [view('v1', 'Namespace health'), view('v2', 'Checkout')]);
    syncSavedViewsNav(store as any, [view('v2', 'Checkout')]);

    expect(store.state['type-map'].virtualTypes.explorer.map((v) => v.name)).toStrictEqual([
      'a2ui-views',
      'a2ui-saved-view:a2ui-demo/v2',
    ]);
    expect(Object.keys(store.state['type-map'].basicTypes.explorer)).toStrictEqual([
      'a2ui-views',
      'a2ui-saved-view:a2ui-demo/v2',
    ]);
  });

  it('ignores refresh errors quietly', async() => {
    const store = makeStore();
    const views = { list: jest.fn().mockRejectedValue(new Error('offline')) } as unknown as SavedViews;

    await expect(refreshSavedViewsNav(store as any, views, 'a2ui-demo')).resolves.toBeUndefined();
    expect(views.list).toHaveBeenCalledWith('a2ui-demo');
  });
});

describe('syncSavedViewsNav with templates and namespaces', () => {
  const names = (store: ReturnType<typeof makeStore>) => store.state['type-map'].virtualTypes.explorer.map((v) => v.name);

  it('leaves templates out of the navigation', () => {
    const store = makeStore();
    const template = { ...view('t1', 'What this app is made of', 'a2ui-views'), pins: { template: { type: 'apps.deployment' } } };

    syncSavedViewsNav(store as any, [template, view('v1', 'Cluster health', 'a2ui-views')], 'a2ui-views');

    expect(names(store)).toStrictEqual(['a2ui-views', 'a2ui-saved-view:a2ui-views/v1']);
  });

  it('keeps views from other namespaces when one namespace is synced', () => {
    const store = makeStore();

    syncSavedViewsNav(store as any, [view('v1', 'Shared', 'a2ui-views')], 'a2ui-views');
    syncSavedViewsNav(store as any, [view('v2', 'Checkout')], 'a2ui-demo');

    expect(names(store)).toStrictEqual(['a2ui-views', 'a2ui-saved-view:a2ui-views/v1', 'a2ui-saved-view:a2ui-demo/v2']);
  });

  it('still prunes stale views within the synced namespace', () => {
    const store = makeStore();

    syncSavedViewsNav(store as any, [view('v1', 'Old'), view('v2', 'Checkout')], 'a2ui-demo');
    syncSavedViewsNav(store as any, [view('v2', 'Checkout')], 'a2ui-demo');

    expect(names(store)).toStrictEqual(['a2ui-views', 'a2ui-saved-view:a2ui-demo/v2']);
  });
});

describe('startSavedViewsNav', () => {
  function watchingStore() {
    const store = makeStore();
    let onChange: ((cluster?: string) => void) | undefined;
    const stop = jest.fn();
    const watch = jest.fn((_getter: unknown, callback: (cluster?: string) => void) => {
      onChange = callback;
      callback(undefined);

      return stop;
    });

    return {
      store: { ...store, watch }, change: (cluster?: string) => onChange?.(cluster), stop
    };
  }
  const listing = () => ({ list: jest.fn().mockResolvedValue([]) } as unknown as SavedViews);
  const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('lists nothing before a cluster is ready', () => {
    const { store } = watchingStore();
    const viewsFor = jest.fn(listing);

    startSavedViewsNav(store as any, viewsFor);

    expect(viewsFor.mock.calls).toHaveLength(0);
  });

  it('lists the demo namespace and the namespace Compose saves to when a cluster is ready', async() => {
    const { store, change } = watchingStore();
    const views = listing();

    startSavedViewsNav(store as any, () => views);
    change('local');
    await flushPromises();

    expect((views.list as jest.Mock).mock.calls).toStrictEqual([['a2ui-demo'], ['a2ui-views']]);
  });

  it('drops the previous cluster\'s entries when the cluster changes', () => {
    const { store, change } = watchingStore();

    store.state['type-map'].virtualTypes.explorer.push({ name: 'a2ui-saved-view:a2ui-demo/old', label: 'Old' });
    startSavedViewsNav(store as any, listing);
    change('downstream');

    expect(store.state['type-map'].virtualTypes.explorer.map((v: { name: string }) => v.name)).toStrictEqual(['a2ui-views']);
  });

  it('stops watching when asked', () => {
    const { store, stop } = watchingStore();

    startSavedViewsNav(store as any, listing)();

    expect(stop).toHaveBeenCalledWith();
  });

  it('covers both namespaces', () => {
    expect(NAV_NAMESPACES).toStrictEqual(['a2ui-demo', 'a2ui-views']);
  });
});
