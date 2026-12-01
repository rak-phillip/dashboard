import { CREATED_BY_LABEL } from '../live/create-plan';
import type { ClusterClient } from './cluster-client';

export const VIEW_LABEL = 'a2ui.rancher.io/view';
const VIEW_KEY = 'view.json';
// Well under a ConfigMap's 1 MiB limit.
const MAX_VIEW_BYTES = 512 * 1024;

/**
 * A generated view kept for later: the A2UI messages that draw the surface (layout and
 * references, not cluster data), the prompt that produced it, and where it was made. Live
 * components (ResourceSummary, ResourceList) show current state when the view is reopened;
 * text the agent wrote stays as written, so the view shows when it was generated.
 */
export interface SavedView {
  /** The ConfigMap's name. */
  id: string;
  namespace: string;
  title: string;
  prompt?: string;
  createdAt: string;
  /** Which host saved it, for example "demo page" or "Liz". */
  source: string;
  messages: unknown[];
}

export type NewView = Omit<SavedView, 'id' | 'createdAt'>;

/**
 * Saved views as ConfigMaps labeled a2ui.rancher.io/view in the namespace they're about, so
 * Kubernetes RBAC decides who can see, share or delete them.
 */
export function createSavedViews(client: ClusterClient) {
  return {
    async save(view: NewView): Promise<SavedView> {
      const createdAt = new Date().toISOString();
      const body = JSON.stringify({
        title: view.title, prompt: view.prompt, createdAt, source: view.source, messages: view.messages
      });

      if (body.length > MAX_VIEW_BYTES) {
        throw new Error(`view is ${ Math.round(body.length / 1024) } KB, over the ${ MAX_VIEW_BYTES / 1024 } KB limit`);
      }

      const created = await client.post('configmap', {
        apiVersion: 'v1',
        kind:       'ConfigMap',
        metadata:   {
          generateName: 'a2ui-view-',
          namespace:    view.namespace,
          labels:       { [VIEW_LABEL]: 'true', [CREATED_BY_LABEL]: 'a2ui-demo' },
          annotations:  { 'a2ui.rancher.io/title': view.title },
        },
        data: { [VIEW_KEY]: body },
      }, { dryRun: false });

      return {
        ...view, id: created?.metadata?.name, createdAt
      };
    },

    async list(namespace: string): Promise<SavedView[]> {
      // Steve splits filter paths on ".", so dotted label keys need bracket notation.
      const res = await client.get('configmap', `${ encodeURIComponent(namespace) }?filter=${ encodeURIComponent(`metadata.labels[${ VIEW_LABEL }]=true`) }`);
      const maps: Record<string, any>[] = res?.data ?? [];

      return maps
        .filter((map) => map?.metadata?.labels?.[VIEW_LABEL] === 'true' && map?.metadata?.namespace === namespace)
        .flatMap((map) => {
          try {
            const stored = JSON.parse(map.data?.[VIEW_KEY] ?? '');

            return Array.isArray(stored?.messages) ? [{
              id:        String(map.metadata.name),
              namespace,
              title:     String(stored.title ?? map.metadata.name),
              prompt:    typeof stored.prompt === 'string' ? stored.prompt : undefined,
              createdAt: String(stored.createdAt ?? map.metadata.creationTimestamp ?? ''),
              source:    String(stored.source ?? ''),
              messages:  stored.messages,
            }] : [];
          } catch {
            return [];
          }
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    remove(view: Pick<SavedView, 'id' | 'namespace'>) {
      return client.delete('configmap', `${ encodeURIComponent(view.namespace) }/${ encodeURIComponent(view.id) }`);
    },
  };
}

export type SavedViews = ReturnType<typeof createSavedViews>;
