import { ref } from 'vue';
import type { Store } from 'vuex';
import { NotificationLevel } from '@shell/types/notifications';
import type { ClusterGet } from '../live/cluster-tools';
import { SAVED_VIEW_ROUTE } from './nav-views';
import { viewFromConfigMap, type SavedView } from './saved-views';
import {
  compare, emptyWatchState, observe, watchTargets, type Observation, type WatchChange, type WatchState
} from './view-watch';

/** A view this browser watches. Views are shared; whether to be told about one is per viewer. */
export interface WatchedView {
  cluster: string;
  namespace: string;
  id: string;
  title: string;
}

const WATCHED_KEY = 'a2ui.watchedViews';
const STATE_PREFIX = 'a2ui.watchState.';

export const WATCH_INTERVAL_MS = 15_000;

const keyOf = (v: Pick<WatchedView, 'cluster' | 'namespace' | 'id'>) => `${ v.cluster }/${ v.namespace }/${ v.id }`;

function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);

    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function store<T>(key: string, value: T | undefined) {
  try {
    if (value === undefined) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Private windows and blocked storage: watching just doesn't persist.
  }
}

/** The views this browser watches, shared by every toggle and the watcher. */
export const watchedViews = ref<WatchedView[]>(load<WatchedView[]>(WATCHED_KEY, []));

export const isWatched = (view: Pick<WatchedView, 'cluster' | 'namespace' | 'id'>) => watchedViews.value.some((w) => keyOf(w) === keyOf(view));

/** Turns watching on or off. Turning it on starts from a fresh baseline: only later changes notify. */
export function setWatched(view: WatchedView, on: boolean) {
  const others = watchedViews.value.filter((w) => keyOf(w) !== keyOf(view));

  watchedViews.value = on ? [...others, view] : others;
  store(WATCHED_KEY, watchedViews.value);
  store(`${ STATE_PREFIX }${ keyOf(view) }`, undefined);
}

const describe = (c: Observation | WatchChange) => `${ c.kind } ${ c.namespace }/${ c.name }`;

/** The notification for one view's changes in one check. */
export function notificationFor(view: WatchedView, changes: WatchChange[], now = Date.now()) {
  const broken = changes.filter((c) => c.unhealthy);
  const recovered = changes.filter((c) => !c.unhealthy);
  const lines = [
    ...broken.map((c) => `${ describe(c) } is unhealthy (${ c.label })`),
    ...recovered.map((c) => (c.gone ? `${ describe(c) } is no longer in the view` : `${ describe(c) } recovered (${ c.label })`)),
  ];

  return {
    id:            `a2ui-watch-${ keyOf(view) }-${ now }`,
    level:         broken.length ? NotificationLevel.Warning : NotificationLevel.Success,
    title:         broken.length ? `"${ view.title }": ${ broken.length } unhealthy` : `"${ view.title }": recovered`,
    message:       lines.join('. '),
    primaryAction: {
      label: 'Open view',
      route: {
        name:   SAVED_VIEW_ROUTE,
        params: {
          cluster: view.cluster, product: 'explorer', namespace: view.namespace, viewId: view.id
        },
      },
    },
  };
}

/**
 * Checks one watched view: reads its ConfigMap, observes its live components and compares them
 * with what the user was last told. A view that can't be read (deleted, or no longer allowed)
 * stops being watched; a check that fails part-way changes nothing.
 */
export async function checkView(view: WatchedView, get: ClusterGet, state: WatchState): Promise<{ state: WatchState; changes: WatchChange[]; view?: SavedView; gone?: boolean }> {
  let saved: SavedView | undefined;

  try {
    saved = viewFromConfigMap(await get('configmap', `${ encodeURIComponent(view.namespace) }/${ encodeURIComponent(view.id) }`));
  } catch (e) {
    const status = (e as { _status?: number })?._status;

    return {
      state, changes: [], gone: status === 404 || status === 403
    };
  }
  if (!saved) {
    return {
      state, changes: [], gone: true
    };
  }

  const observations = (await Promise.all(watchTargets(saved.messages).map((target) => observe(get, target)))).flat();

  return { ...compare(state, observations), view: saved };
}

/**
 * Runs while Dashboard is open, on every page: checks each watched view every 15 s with the
 * user's own session (through each cluster's proxy, so no cluster store needs loading) and adds
 * a Dashboard notification when something in it breaks or recovers.
 */
export function startViewWatcher(rootStore: Store<any>, intervalMs = WATCH_INTERVAL_MS) {
  let running = false;

  const getFor = (cluster: string): ClusterGet => (type, path) => rootStore.dispatch('management/request', { url: `/k8s/clusters/${ encodeURIComponent(cluster) }/v1/${ type }${ path ? `/${ path }` : '' }` });

  async function tick() {
    if (running || !watchedViews.value.length) {
      return;
    }
    running = true;
    try {
      for (const view of [...watchedViews.value]) {
        const stateKey = `${ STATE_PREFIX }${ keyOf(view) }`;

        try {
          const result = await checkView(view, getFor(view.cluster), load<WatchState>(stateKey, emptyWatchState()));

          if (result.gone) {
            setWatched(view, false);
            continue;
          }
          store(stateKey, result.state);
          if (result.changes.length) {
            await rootStore.dispatch('notifications/add', notificationFor({ ...view, title: result.view?.title ?? view.title }, result.changes));
          }
        } catch (e) {
          console.warn(`[a2ui] could not check watched view ${ keyOf(view) }`, e); // eslint-disable-line no-console
        }
      }
    } finally {
      running = false;
    }
  }

  const timer = setInterval(tick, intervalMs);

  tick();

  return () => clearInterval(timer);
}
