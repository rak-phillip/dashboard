import { trimWorkloadSummary, WORKLOAD_TYPES, type ClusterGet } from '../live/cluster-tools';
import { dataSourceFor } from './extensions';
import { isUnhealthy, listableType, listResources } from './resource-list';

type Json = Record<string, any>;

/** What a saved view watches: a ResourceList query (no name) or one ResourceSummary (a name). */
export interface WatchTarget {
  kind: string;
  namespace?: string;
  name?: string;
  labelSelector?: string;
}

/** One resource's state at one check. */
export interface Observation {
  kind: string;
  namespace: string;
  name: string;
  unhealthy: boolean;
  /** Short state wording for the notification, for example "0/3 ready" or "DoesNotExist". */
  label: string;
}

export interface WatchChange extends Observation {
  /** The resource left a list it was unhealthy in (it recovered or was deleted). */
  gone?: boolean;
}

/**
 * The last state the user was told about (`seen`) and states seen once but not yet twice
 * (`pending`). A change is reported only when it shows on two checks in a row, so a rollout's
 * brief unready pods don't notify.
 */
export interface WatchState {
  baselined: boolean;
  seen: Record<string, Observation>;
  pending: Record<string, Observation>;
}

export const MAX_WATCH_TARGETS = 20;

export const emptyWatchState = (): WatchState => ({
  baselined: false, seen: {}, pending: {}
});

const keyOf = (o: { kind: string; namespace: string; name: string }) => `${ o.kind }/${ o.namespace }/${ o.name }`;

function readPointer(model: unknown, pointer: string): unknown {
  return pointer.split('/').filter(Boolean).reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Json)[key] : undefined), model);
}

function writePointer(model: Json, pointer: string, value: unknown): Json {
  const keys = pointer.split('/').filter(Boolean);

  if (!keys.length) {
    return value && typeof value === 'object' ? { ...(value as Json) } : {};
  }

  let node = model;

  keys.slice(0, -1).forEach((key) => {
    node[key] = node[key] && typeof node[key] === 'object' ? node[key] : {};
    node = node[key];
  });
  node[keys[keys.length - 1]] = value;

  return model;
}

/**
 * The live components in a view's A2UI messages, with data bindings resolved against each
 * surface's data model. A binding to /context (a template) has no value outside a page, so
 * its component is skipped.
 */
export function watchTargets(messages: unknown[]): WatchTarget[] {
  const models: Record<string, Json> = {};
  const components: { surfaceId: string; component: Json }[] = [];

  messages.forEach((message) => {
    const m = message as Json;

    if (m?.updateDataModel?.surfaceId) {
      const { surfaceId, path, value } = m.updateDataModel;

      models[surfaceId] = writePointer(models[surfaceId] ?? {}, String(path ?? '/'), value);
    }
    (m?.updateComponents?.components ?? []).forEach((component: Json) => components.push({ surfaceId: m.updateComponents.surfaceId, component }));
  });

  const text = (surfaceId: string, value: unknown): string | undefined => {
    const resolved = value && typeof value === 'object' && '@path' in (value as Json) ? readPointer(models[surfaceId], String((value as Json)['@path'])) : value;

    return typeof resolved === 'string' && resolved.trim() ? resolved.trim() : undefined;
  };

  const targets = new Map<string, WatchTarget>();

  components.forEach(({ surfaceId, component }) => {
    const kind = text(surfaceId, component.kind);
    const namespace = text(surfaceId, component.namespace);

    if (!kind) {
      return;
    }
    if (component.component === 'ResourceSummary') {
      const name = text(surfaceId, component.name);

      if (namespace && name) {
        targets.set(`s:${ kind }/${ namespace }/${ name }`, {
          kind, namespace, name
        });
      }
    } else if (component.component === 'ResourceList') {
      const labelSelector = text(surfaceId, component.labelSelector);
      const boundButMissing = (value: unknown) => value && typeof value === 'object' && !text(surfaceId, value);

      if (!boundButMissing(component.namespace) && !boundButMissing(component.labelSelector)) {
        targets.set(`l:${ kind }/${ namespace ?? '' }/${ labelSelector ?? '' }`, {
          kind, namespace, labelSelector
        });
      }
    }
  });

  return [...targets.values()].slice(0, MAX_WATCH_TARGETS);
}

function stateLabel(kind: string, resource: Json): string {
  if (kind in WORKLOAD_TYPES) {
    const { replicas, rollout } = trimWorkloadSummary(resource, kind);

    return `${ replicas.ready }/${ replicas.desired } ready${ rollout === 'stalled' ? ' · rollout stalled' : '' }`;
  }
  const source = dataSourceFor(kind);

  if (source) {
    const status = source.status(resource);

    return status.stateLabel ?? `${ status.ready }/${ status.desired } ready`;
  }

  return String(resource?.status?.phase ?? '');
}

const isNotFound = (e: unknown) => (e as { _status?: number; status?: number })?._status === 404 || (e as { status?: number })?.status === 404;

/** The current state of everything a target covers. Throws when the cluster can't be read. */
export async function observe(get: ClusterGet, target: WatchTarget): Promise<Observation[]> {
  if (!target.name) {
    const listed = await listResources(get, target);

    return listed.map(({ kind, resource }) => ({
      kind,
      namespace: String(resource.metadata?.namespace ?? ''),
      name:      String(resource.metadata?.name ?? ''),
      unhealthy: isUnhealthy(resource, kind),
      label:     stateLabel(kind, resource),
    }));
  }

  const type = listableType(target.kind);
  const namespace = String(target.namespace ?? '');

  if (!type) {
    return [];
  }

  try {
    const resource = await get(type, `${ encodeURIComponent(namespace) }/${ encodeURIComponent(target.name) }`);

    return [{
      kind: target.kind, namespace, name: target.name, unhealthy: isUnhealthy(resource, target.kind), label: stateLabel(target.kind, resource)
    }];
  } catch (e) {
    if (isNotFound(e)) {
      return [{
        kind: target.kind, namespace, name: target.name, unhealthy: true, label: 'not found'
      }];
    }
    throw e;
  }
}

/**
 * Compares a check with what the user was last told. The first check only records a baseline.
 * A resource that turns unhealthy, recovers, or leaves the view while unhealthy is reported once
 * it shows the same way on two checks in a row; healthy resources coming and going are not news.
 */
export function compare(state: WatchState, observations: Observation[]): { state: WatchState; changes: WatchChange[] } {
  const now: Record<string, Observation> = Object.fromEntries(observations.map((o) => [keyOf(o), o]));

  if (!state.baselined) {
    return {
      state: {
        baselined: true, seen: now, pending: {}
      },
      changes: []
    };
  }

  const seen = { ...state.seen };
  const pending: Record<string, Observation> = {};
  const changes: WatchChange[] = [];

  new Set([...Object.keys(now), ...Object.keys(state.seen), ...Object.keys(state.pending)]).forEach((key) => {
    const before = state.seen[key];
    const current = now[key];
    const unhealthyNow = !!current?.unhealthy;

    if (unhealthyNow === !!before?.unhealthy) {
      if (current) {
        seen[key] = current;
      } else {
        delete seen[key];
      }

      return;
    }
    if (!!state.pending[key]?.unhealthy !== unhealthyNow || !(key in state.pending)) {
      pending[key] = current ?? {
        ...before, unhealthy: false, label: 'gone'
      };

      return;
    }

    if (current) {
      changes.push(current);
      seen[key] = current;
    } else {
      changes.push({
        ...before, unhealthy: false, label: 'gone', gone: true
      });
      delete seen[key];
    }
  });

  return {
    state: {
      baselined: true, seen, pending
    },
    changes
  };
}
