import { CREATED_BY_LABEL } from '../live/create-plan';
import type { ClusterClient } from './cluster-client';

export const VIEW_LABEL = 'a2ui.rancher.io/view';

/** One label per placement, so a view can be pinned in more than one place. */
export const PIN_LABELS = {
  clusterDashboard: 'a2ui.rancher.io/pin-cluster-dashboard',
  resourceType:     'a2ui.rancher.io/pin-resource-type',
  resourceName:     'a2ui.rancher.io/pin-resource-name',
  templateType:     'a2ui.rancher.io/template-type',
} as const;

/**
 * Where views pinned to the cluster dashboard live, since ConfigMaps are namespaced. Anyone who
 * can read ConfigMaps here sees the pinned views; anyone who can create them here can pin.
 */
export const CLUSTER_VIEWS_NAMESPACE = 'a2ui-views';

const VIEW_KEY = 'view.json';
// Well under a ConfigMap's 1 MiB limit.
const MAX_VIEW_BYTES = 512 * 1024;
const LABEL_VALUE = /^[A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?$/;

export interface ViewPins {
  clusterDashboard?: boolean;
  /** A resource in the view's namespace; the view opens on that resource's Investigate tab. */
  resource?: { type: string; name: string };
  /** A template bound to /context, shown on the Investigate tab of every resource of this type. */
  template?: { type: string };
}

/**
 * A generated view kept for later: the A2UI messages that draw the surface (layout and
 * references, not cluster data), the prompt that produced it, and where it was made. Live
 * components (ResourceSummary, ResourceList) show current state when the view is reopened;
 * text the agent wrote stays as written, so the view shows when it was generated.
 */
export interface SavedView {
  /** The ConfigMap's name. */
  id: string;
  /** Where the ConfigMap is stored. */
  namespace: string;
  /** The namespace the view is about, which its tools and Regenerate use. */
  aboutNamespace: string;
  title: string;
  prompt?: string;
  createdAt: string;
  /** Which host saved it, for example "demo page" or "Liz". */
  source: string;
  messages: unknown[];
  pins: ViewPins;
}

export interface NewView {
  /** The namespace the view is about. */
  namespace: string;
  title: string;
  prompt?: string;
  source: string;
  messages: unknown[];
  pins?: ViewPins;
}

/** A saved view from its ConfigMap, or undefined when it isn't one. */
export function viewFromConfigMap(map: Record<string, any>): SavedView | undefined {
  try {
    const stored = JSON.parse(map?.data?.[VIEW_KEY] ?? '');
    const mapLabels = map.metadata.labels ?? {};
    const namespace = String(map.metadata.namespace ?? '');

    return Array.isArray(stored?.messages) ? {
      id:             String(map.metadata.name),
      namespace,
      aboutNamespace: typeof stored.aboutNamespace === 'string' ? stored.aboutNamespace : namespace,
      title:          String(stored.title ?? map.metadata.name),
      prompt:         typeof stored.prompt === 'string' ? stored.prompt : undefined,
      createdAt:      String(stored.createdAt ?? map.metadata.creationTimestamp ?? ''),
      source:         String(stored.source ?? ''),
      messages:       stored.messages,
      pins:           {
        clusterDashboard: mapLabels[PIN_LABELS.clusterDashboard] === 'true' || undefined,
        resource:         mapLabels[PIN_LABELS.resourceType] && mapLabels[PIN_LABELS.resourceName] ? { type: mapLabels[PIN_LABELS.resourceType], name: mapLabels[PIN_LABELS.resourceName] } : undefined,
        ...(mapLabels[PIN_LABELS.templateType] ? { template: { type: mapLabels[PIN_LABELS.templateType] } } : {}),
      },
    } : undefined;
  } catch {
    return undefined;
  }
}

const isNotFound = (e: unknown) => (e as { _status?: number; status?: number })?._status === 404 || (e as { status?: number })?.status === 404;

/**
 * Saved views as ConfigMaps labeled a2ui.rancher.io/view, so Kubernetes RBAC decides who can see,
 * share or delete them. Unpinned and resource-pinned views live in the namespace they're about;
 * views pinned to the cluster dashboard live in CLUSTER_VIEWS_NAMESPACE.
 */
export function createSavedViews(client: ClusterClient) {
  async function ensureNamespace(name: string) {
    try {
      await client.get('namespace', encodeURIComponent(name));
    } catch (e) {
      if (!isNotFound(e)) {
        throw e;
      }
      await client.post('namespace', {
        apiVersion: 'v1', kind: 'Namespace', metadata: { name, labels: { [CREATED_BY_LABEL]: 'a2ui-demo' } }
      }, { dryRun: false });
    }
  }

  async function list(namespace: string, labels: Record<string, string> = {}): Promise<SavedView[]> {
    const wanted = { [VIEW_LABEL]: 'true', ...labels };
    // Steve splits filter paths on ".", so dotted label keys need bracket notation.
    const query = Object.entries(wanted).map(([key, value]) => `filter=${ encodeURIComponent(`metadata.labels[${ key }]=${ value }`) }`).join('&');
    let res;

    try {
      res = await client.get('configmap', `${ encodeURIComponent(namespace) }?${ query }`);
    } catch (e) {
      if (isNotFound(e)) {
        return [];
      }
      throw e;
    }

    const maps: Record<string, any>[] = res?.data ?? [];

    return maps
      .filter((map) => map?.metadata?.namespace === namespace && Object.entries(wanted).every(([key, value]) => map?.metadata?.labels?.[key] === value))
      .flatMap((map) => viewFromConfigMap(map) ?? [])
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return {
    async save(view: NewView): Promise<SavedView> {
      const pins = view.pins ?? {};
      const shared = !!(pins.clusterDashboard || pins.template);
      const namespace = shared ? CLUSTER_VIEWS_NAMESPACE : view.namespace;
      const createdAt = new Date().toISOString();
      const body = JSON.stringify({
        title: view.title, prompt: view.prompt, createdAt, source: view.source, aboutNamespace: view.namespace, messages: view.messages
      });

      if (body.length > MAX_VIEW_BYTES) {
        throw new Error(`view is ${ Math.round(body.length / 1024) } KB, over the ${ MAX_VIEW_BYTES / 1024 } KB limit`);
      }
      if (pins.resource && (pins.clusterDashboard || !LABEL_VALUE.test(pins.resource.type) || !LABEL_VALUE.test(pins.resource.name))) {
        throw new Error('a view pinned to a resource must stay in that resource\'s namespace and name a valid resource');
      }
      if (pins.template && (pins.clusterDashboard || pins.resource || !LABEL_VALUE.test(pins.template.type))) {
        throw new Error('a template stands alone and must name a valid resource type');
      }
      if (shared) {
        await ensureNamespace(CLUSTER_VIEWS_NAMESPACE);
      }

      const labels: Record<string, string> = { [VIEW_LABEL]: 'true', [CREATED_BY_LABEL]: 'a2ui-demo' };

      if (pins.clusterDashboard) {
        labels[PIN_LABELS.clusterDashboard] = 'true';
      }
      if (pins.resource) {
        labels[PIN_LABELS.resourceType] = pins.resource.type;
        labels[PIN_LABELS.resourceName] = pins.resource.name;
      }
      if (pins.template) {
        labels[PIN_LABELS.templateType] = pins.template.type;
      }

      const created = await client.post('configmap', {
        apiVersion: 'v1',
        kind:       'ConfigMap',
        metadata:   {
          generateName: 'a2ui-view-', namespace, labels, annotations: { 'a2ui.rancher.io/title': view.title }
        },
        data: { [VIEW_KEY]: body },
      }, { dryRun: false });

      return {
        id: created?.metadata?.name, namespace, aboutNamespace: view.namespace, title: view.title, prompt: view.prompt, createdAt, source: view.source, messages: view.messages, pins
      };
    },

    list: (namespace: string) => list(namespace),

    /** Views pinned to the cluster dashboard. */
    listPinnedToClusterDashboard: () => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.clusterDashboard]: 'true' }),

    /** Templates for a resource type, shown on the Investigate tab of every resource of that type. */
    listTemplatesFor: (type: string) => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.templateType]: type }),

    /** Views pinned to one resource, shown on its Investigate tab. */
    listPinnedTo: (namespace: string, resource: { type: string; name: string }) => list(namespace, { [PIN_LABELS.resourceType]: resource.type, [PIN_LABELS.resourceName]: resource.name }),

    remove(view: Pick<SavedView, 'id' | 'namespace'>) {
      return client.delete('configmap', `${ encodeURIComponent(view.namespace) }/${ encodeURIComponent(view.id) }`);
    },
  };
}

export type SavedViews = ReturnType<typeof createSavedViews>;
