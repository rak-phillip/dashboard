import type { A2uiSession } from '../a2ui-vue';

/**
 * What the page is about, written into every surface's data model at /context. A template binds
 * to these paths instead of naming a resource, so one view renders for any resource of a kind.
 */
export interface ViewContext {
  kind: string;
  /** Steve type, for example apps.deployment. */
  type: string;
  name: string;
  namespace: string;
  /** The workload's pod selector as equality terms, for example "app=checkout". */
  podSelector: string;
}

export const CONTEXT_PATH = '/context';

/** Context for a view above a resource list: the list's type, and no single resource. */
export function contextForList(type: string): ViewContext {
  return {
    kind: 'List', type, name: '', namespace: '', podSelector: ''
  };
}

/** Context for a workload model or object (anything with type, metadata and spec.selector). */
export function contextForResource(kind: string, resource: { type?: string; metadata?: { name?: string; namespace?: string }; spec?: { selector?: { matchLabels?: Record<string, string> } } }): ViewContext {
  const labels = resource?.spec?.selector?.matchLabels ?? {};

  return {
    kind,
    type:        resource?.type ?? '',
    name:        resource?.metadata?.name ?? '',
    namespace:   resource?.metadata?.namespace ?? '',
    podSelector: Object.entries(labels).map(([key, value]) => `${ key }=${ value }`).join(','),
  };
}

/** Writes the context into every surface of the session; call after each rendered batch. */
export function applyViewContext(session: A2uiSession, context: ViewContext | undefined) {
  if (!context) {
    return;
  }

  const messages = [...session.processor.getSurfaces().keys()].map((surfaceId) => ({
    version:         '1.0',
    updateDataModel: {
      surfaceId, path: CONTEXT_PATH, value: { ...context }
    }
  }));

  if (messages.length) {
    session.process(messages);
  }
}

export type TemplateCheck = { ok: true } | { ok: false; reason: 'noContext' | 'literal'; found: string[] };

/**
 * Whether messages can serve as a template for every resource of the context's kind: they must
 * bind to /context somewhere, and no component or data value may still name this resource or
 * its namespace (which would show one resource's facts on every other resource's page).
 */
export function checkTemplate(messages: readonly unknown[], context: ViewContext): TemplateCheck {
  const relevant = messages.flatMap((m) => {
    const message = m as { updateComponents?: { components?: unknown[] }; updateDataModel?: { path?: string; value?: unknown } };

    if (message?.updateComponents) {
      return message.updateComponents.components ?? [];
    }
    if (message?.updateDataModel && message.updateDataModel.path !== CONTEXT_PATH) {
      return [message.updateDataModel.value];
    }

    return [];
  });
  const text = JSON.stringify(relevant);

  if (!text.includes(`"${ CONTEXT_PATH }/`)) {
    return {
      ok: false, reason: 'noContext', found: []
    };
  }

  // A name counts inside generated names too (checkout-7f77b76d55-h2hb7), so only letters and digits continue a word.
  const token = (value: string) => new RegExp(`(^|[^A-Za-z0-9])${ value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }($|[^A-Za-z0-9])`);
  const found = [context.name, context.namespace].filter((value) => value && token(value).test(text));

  return found.length ? {
    ok: false, reason: 'literal', found
  } : { ok: true };
}
