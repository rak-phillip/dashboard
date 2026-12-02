import { ref } from 'vue';
import { CREATED_BY_LABEL } from '../live/create-plan';
import type { ClusterClient } from './cluster-client';

export const VIEW_LABEL = 'a2ui.rancher.io/view';

/** One label per placement, so a view can be pinned in more than one place. */
export const PIN_LABELS = {
  clusterDashboard: 'a2ui.rancher.io/pin-cluster-dashboard',
  resourceType:     'a2ui.rancher.io/pin-resource-type',
  resourceName:     'a2ui.rancher.io/pin-resource-name',
  templateType:     'a2ui.rancher.io/template-type',
  cardType:         'a2ui.rancher.io/card-type',
  panelList:        'a2ui.rancher.io/panel-list',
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
  /** A template shown as a card in the row of cards on the detail page of every resource of this type. */
  card?: { type: string };
  /** A view shown in a panel above a resource list, such as the Workloads list ("workload"). */
  panel?: { list: string };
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
  /** Only in the author's browser until it's published. */
  draft?: boolean;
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
        ...(mapLabels[PIN_LABELS.cardType] ? { card: { type: mapLabels[PIN_LABELS.cardType] } } : {}),
        ...(mapLabels[PIN_LABELS.panelList] ? { panel: { list: mapLabels[PIN_LABELS.panelList] } } : {}),
      },
    } : undefined;
  } catch {
    return undefined;
  }
}

/** Where drafts are kept: private to their author, unlike a ConfigMap. */
export interface DraftStore {
  read(): SavedView[];
  write(drafts: SavedView[]): void;
}

const DRAFTS_KEY = 'a2ui-demo.drafts.v2';

/**
 * Drafts in this browser, one list per Rancher user: browser storage is shared by everyone who
 * signs in with the same browser profile, so the key carries the user's principal (gap log A71).
 * With no signed-in user there are no drafts, and saving one is refused.
 */
export function browserDrafts(owner: () => string | undefined, storage: Storage | undefined = globalThis.localStorage): DraftStore {
  const key = () => {
    const principal = owner();

    return principal ? `${ DRAFTS_KEY }:${ principal }` : undefined;
  };

  // v1 kept one list for everyone using this browser; it's dropped rather than handed to whoever reads first.
  storage?.removeItem('a2ui-demo.drafts.v1');

  return {
    read() {
      const k = key();

      if (!k) {
        return [];
      }
      try {
        const stored = JSON.parse(storage?.getItem(k) ?? '[]');

        return Array.isArray(stored) ? stored.filter((d) => d && typeof d.id === 'string' && Array.isArray(d.messages)).map((d) => ({ ...d, draft: true })) : [];
      } catch {
        return [];
      }
    },
    write(drafts) {
      const k = key();

      if (!k) {
        throw new Error('sign in to keep drafts');
      }
      storage?.setItem(k, JSON.stringify(drafts));
    },
  };
}

/** Bumped on every save, draft, publish and delete, so pages listing views can reload. */
export const savedViewsVersion = ref(0);

/** The storage namespace and labels a view gets for its pins, published or not. */
function placementOf(view: NewView): { namespace: string; labels: Record<string, string>; pins: ViewPins } {
  const pins = view.pins ?? {};
  const shared = !!(pins.clusterDashboard || pins.template || pins.card || pins.panel);
  const labels: Record<string, string> = { [VIEW_LABEL]: 'true', [CREATED_BY_LABEL]: 'a2ui-demo' };

  if (pins.resource && (pins.clusterDashboard || !LABEL_VALUE.test(pins.resource.type) || !LABEL_VALUE.test(pins.resource.name))) {
    throw new Error('a view pinned to a resource must stay in that resource\'s namespace and name a valid resource');
  }
  if (pins.template && (pins.clusterDashboard || pins.resource || !LABEL_VALUE.test(pins.template.type))) {
    throw new Error('a template stands alone and must name a valid resource type');
  }
  const placements = [pins.clusterDashboard, pins.resource, pins.template, pins.card, pins.panel].filter(Boolean).length;

  if (placements > 1) {
    throw new Error('a view has one placement: the cluster dashboard, a resource, a template, a card or a panel');
  }
  if ((pins.card && !LABEL_VALUE.test(pins.card.type)) || (pins.panel && !LABEL_VALUE.test(pins.panel.list))) {
    throw new Error('a card or panel must name a valid resource type');
  }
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
  if (pins.card) {
    labels[PIN_LABELS.cardType] = pins.card.type;
  }
  if (pins.panel) {
    labels[PIN_LABELS.panelList] = pins.panel.list;
  }

  return {
    namespace: shared ? CLUSTER_VIEWS_NAMESPACE : view.namespace, labels, pins
  };
}

const isNotFound = (e: unknown) => (e as { _status?: number; status?: number })?._status === 404 || (e as { status?: number })?.status === 404;

/**
 * Saved views as ConfigMaps labeled a2ui.rancher.io/view, so Kubernetes RBAC decides who can see,
 * share or delete them. Unpinned and resource-pinned views live in the namespace they're about;
 * views pinned to the cluster dashboard live in CLUSTER_VIEWS_NAMESPACE.
 */
const NO_DRAFTS: DraftStore = {
  read:  () => [],
  write: () => {
    throw new Error('drafts are not available here');
  },
};

export function createSavedViews(client: ClusterClient, drafts: DraftStore = NO_DRAFTS) {
  const changed = () => {
    savedViewsVersion.value++;
  };

  // The author's drafts that would land in this namespace with these labels once published.
  function draftsIn(namespace: string, wanted: Record<string, string>): SavedView[] {
    return drafts.read().filter((d) => {
      try {
        const placed = placementOf({ ...d, namespace: d.aboutNamespace });

        return placed.namespace === namespace && Object.entries(wanted).every(([key, value]) => placed.labels[key] === value);
      } catch {
        return false;
      }
    });
  }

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
        return draftsIn(namespace, wanted);
      }
      throw e;
    }

    const maps: Record<string, any>[] = res?.data ?? [];

    return [...draftsIn(namespace, wanted), ...maps
      .filter((map) => map?.metadata?.namespace === namespace && Object.entries(wanted).every(([key, value]) => map?.metadata?.labels?.[key] === value))
      .flatMap((map) => viewFromConfigMap(map) ?? [])
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))];
  }

  const views = {
    async save(view: NewView): Promise<SavedView> {
      const { namespace, labels, pins } = placementOf(view);
      const createdAt = new Date().toISOString();
      const body = JSON.stringify({
        title: view.title, prompt: view.prompt, createdAt, source: view.source, aboutNamespace: view.namespace, messages: view.messages
      });

      if (body.length > MAX_VIEW_BYTES) {
        throw new Error(`view is ${ Math.round(body.length / 1024) } KB, over the ${ MAX_VIEW_BYTES / 1024 } KB limit`);
      }
      if (namespace === CLUSTER_VIEWS_NAMESPACE) {
        await ensureNamespace(CLUSTER_VIEWS_NAMESPACE);
      }

      const created = await client.post('configmap', {
        apiVersion: 'v1',
        kind:       'ConfigMap',
        metadata:   {
          generateName: 'a2ui-view-', namespace, labels, annotations: { 'a2ui.rancher.io/title': view.title }
        },
        data: { [VIEW_KEY]: body },
      }, { dryRun: false });

      changed();

      return {
        id: created?.metadata?.name, namespace, aboutNamespace: view.namespace, title: view.title, prompt: view.prompt, createdAt, source: view.source, messages: view.messages, pins
      };
    },

    /** Keeps the view in this browser only, where it's drawn for its author until it's published. */
    saveDraft(view: NewView): SavedView {
      const { namespace, pins } = placementOf(view);
      const draft: SavedView = {
        id:             `draft-${ Date.now().toString(36) }${ Math.random().toString(36).slice(2, 6) }`,
        namespace,
        aboutNamespace: view.namespace,
        title:          view.title,
        prompt:         view.prompt,
        createdAt:      new Date().toISOString(),
        source:         view.source,
        messages:       view.messages,
        pins,
        draft:          true,
      };

      if (JSON.stringify(draft).length > MAX_VIEW_BYTES) {
        throw new Error(`view is over the ${ MAX_VIEW_BYTES / 1024 } KB limit`);
      }
      drafts.write([draft, ...drafts.read()]);
      changed();

      return draft;
    },

    /** One of the signed-in author's drafts in this browser. */
    getDraft: (id: string): SavedView | undefined => drafts.read().find((d) => d.id === id),

    /** Replaces a draft's content and placement in place, keeping its id so where it's shown stays the same. */
    updateDraft(id: string, view: NewView): SavedView {
      const existing = drafts.read();
      const index = existing.findIndex((d) => d.id === id);

      if (index < 0) {
        throw new Error('that draft is no longer in this browser');
      }
      const { namespace, pins } = placementOf(view);
      const updated: SavedView = {
        ...existing[index],
        namespace,
        aboutNamespace: view.namespace,
        title:          view.title,
        prompt:         view.prompt,
        createdAt:      new Date().toISOString(),
        source:         view.source,
        messages:       view.messages,
        pins,
        draft:          true,
      };

      if (JSON.stringify(updated).length > MAX_VIEW_BYTES) {
        throw new Error(`view is over the ${ MAX_VIEW_BYTES / 1024 } KB limit`);
      }
      drafts.write(existing.map((d, i) => (i === index ? updated : d)));
      changed();

      return updated;
    },

    /** Saves a draft as a ConfigMap where it's pinned, so everyone with access sees it, then drops the draft. */
    async publish(draft: SavedView): Promise<SavedView> {
      const published = await views.save({
        namespace: draft.aboutNamespace, title: draft.title, prompt: draft.prompt, source: draft.source, messages: draft.messages, pins: draft.pins
      });

      drafts.write(drafts.read().filter((d) => d.id !== draft.id));
      changed();

      return published;
    },

    list: (namespace: string) => list(namespace),

    /** Views pinned to the cluster dashboard. */
    listPinnedToClusterDashboard: () => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.clusterDashboard]: 'true' }),

    /** Templates for a resource type, shown on the Investigate tab of every resource of that type. */
    listTemplatesFor: (type: string) => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.templateType]: type }),

    /** Cards for a resource type, shown in the row of cards on the detail page of every resource of that type. */
    listCardsFor: (type: string) => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.cardType]: type }),

    /** Panels above a resource list, such as the Workloads list. */
    listPanelsFor: (listType: string) => list(CLUSTER_VIEWS_NAMESPACE, { [PIN_LABELS.panelList]: listType }),

    /** Views pinned to one resource, shown on its Investigate tab. */
    listPinnedTo: (namespace: string, resource: { type: string; name: string }) => list(namespace, { [PIN_LABELS.resourceType]: resource.type, [PIN_LABELS.resourceName]: resource.name }),

    async remove(view: Pick<SavedView, 'id' | 'namespace' | 'draft'>) {
      if (view.draft) {
        drafts.write(drafts.read().filter((d) => d.id !== view.id));
      } else {
        await client.delete('configmap', `${ encodeURIComponent(view.namespace) }/${ encodeURIComponent(view.id) }`);
      }
      changed();
    },
  };

  return views;
}

export type SavedViews = ReturnType<typeof createSavedViews>;
