import { shallowReactive } from 'vue';
import type { VueCatalog } from '../a2ui-vue';
import type { LiveResourceStatus } from '../rancher-catalog/live-resource';

type Json = Record<string, any>;

/**
 * What every registration states, after the extension point catalog RFD's descriptors: what it
 * is (also what the model reads), since when it exists, how stable it is, and who registered it.
 */
export interface A2uiDescriptor {
  /** Unique within its hook: a catalog id, a resource kind, or an action name. */
  name: string;
  /** For people and for the model. */
  description: string;
  since: string;
  stability: 'stable' | 'best-effort';
  /** The extension that registered it, for conflicts and audit. */
  owner: string;
}

/** collect: every registered catalog is added to the host's catalogs. */
export interface A2uiCatalogExtension extends A2uiDescriptor {
  catalog: VueCatalog;
}

/**
 * provide (one per kind): how Dashboard reads a resource kind for agent UI. `status` drives live
 * badges and lists; `project` is the only view of a resource the model ever gets, so it decides
 * what's redacted (the transform hook).
 */
export interface A2uiDataSource extends A2uiDescriptor {
  /** The kind the model uses, for example "Certificate". `name` is the same value. */
  kind: string;
  /** Steve type, for example "cert-manager.io.certificate". */
  type: string;
  status: (resource: Json) => LiveResourceStatus;
  project: (resource: Json) => Json;
}

/** Read access an action's checks get: the user's own session, in the page's cluster. */
export interface A2uiLookup {
  /** GET one resource or list by Steve type and path ("namespace/name" or "namespace"); rejects on 404. */
  get: (type: string, path: string) => Promise<Json>;
}

/**
 * A browser-side write action that changes one field of one resource. The host builds the
 * guarded JSON patch, has Kubernetes dry-run it, shows the review, and applies it on confirm.
 */
export interface A2uiFieldChange {
  type: 'field-change';
  /** The data source kind it changes. */
  kind: string;
  /** JSON Pointer of the field, for example "/spec/renewBefore". */
  path: string;
  /** Returns a reason when the value is unacceptable, given the live resource; may look things up. */
  validate: (value: unknown, resource: Json, lookup: A2uiLookup) => string | undefined | Promise<string | undefined>;
  /** One line for the review, for example "Certificate shop/shop-tls: renew before 360h → 720h". */
  summary: (target: { namespace: string; name: string }, from: unknown, to: unknown) => string;
}

/**
 * A browser-side write action that creates resources the extension builds from the action's
 * context. The host puts them in the page's namespace, has Kubernetes dry-run them, shows the
 * create review, and creates them on confirm.
 */
export interface A2uiCreate {
  type: 'create';
  /** Builds the manifests, without namespaces (the host sets them). */
  build: (context: Record<string, unknown>) => Json[];
  /** Returns a reason when the request is unacceptable; may look things up in the namespace. */
  validate?: (context: Record<string, unknown>, namespace: string, lookup: A2uiLookup) => string | undefined | Promise<string | undefined>;
  /** One line for the review, for example "Create a self-signed Issuer payments-ca in a2ui-shop". */
  summary: (context: Record<string, unknown>, namespace: string) => string;
}

/** provide (one per action name): a write action handled in the browser, never by the agent. */
export interface A2uiActionExtension extends A2uiDescriptor {
  /** What goes in the action's context, by key, for the model. */
  context: Record<string, string>;
  /** When and how the model should offer it. */
  rules: string[];
  handler: A2uiFieldChange | A2uiCreate;
}

export interface A2uiWriteEvent {
  type: 'change' | 'create';
  action: string;
  resources: { kind: string; namespace: string; name: string }[];
}

/** observe: told about every confirmed write, for audit or analytics; return values are ignored. */
export interface A2uiObserver extends A2uiDescriptor {
  onWrite: (event: A2uiWriteEvent) => void;
}

const registry = shallowReactive({
  catalogs:    [] as A2uiCatalogExtension[],
  dataSources: [] as A2uiDataSource[],
  actions:     [] as A2uiActionExtension[],
  observers:   [] as A2uiObserver[],
});

// provide hooks keep the first registration and warn about the rest, like the WASM prototype.
function provideOnce<T extends A2uiDescriptor>(list: T[], entry: T, hook: string) {
  const existing = list.find((e) => e.name === entry.name);

  if (existing) {
    console.warn(`[a2ui] ${ hook } "${ entry.name }" from ${ entry.owner } ignored: already registered by ${ existing.owner }`); // eslint-disable-line no-console

    return false;
  }
  list.push(entry);

  return true;
}

export function registerA2uiCatalog(entry: A2uiCatalogExtension) {
  registry.catalogs = [...registry.catalogs.filter((e) => e.name !== entry.name), entry];
}

export function registerA2uiDataSource(entry: A2uiDataSource) {
  // A data source's projection reaches the model, so Secrets can't be one.
  if (entry.kind === 'Secret' || entry.type === 'secret') {
    console.warn(`[a2ui] data source "${ entry.name }" from ${ entry.owner } refused: Secrets can't be read for the model`); // eslint-disable-line no-console

    return;
  }

  const list = [...registry.dataSources];

  if (provideOnce(list, entry, 'data source')) {
    registry.dataSources = list;
  }
}

export function registerA2uiAction(entry: A2uiActionExtension) {
  const list = [...registry.actions];

  if (provideOnce(list, entry, 'action')) {
    registry.actions = list;
  }
}

export function registerA2uiObserver(entry: A2uiObserver) {
  registry.observers = [...registry.observers.filter((e) => e.name !== entry.name), entry];
}

export function a2uiRegistry() {
  return registry;
}

export const dataSourceFor = (kind: string) => registry.dataSources.find((d) => d.kind === kind);
export const dataSourceForType = (type: string) => registry.dataSources.find((d) => d.type === type);
export const actionFor = (name: string) => registry.actions.find((a) => a.name === name);

/** Tells observers about a confirmed write; an observer that throws can't break the write. */
export function notifyWrite(event: A2uiWriteEvent) {
  registry.observers.forEach((observer) => {
    try {
      observer.onWrite(event);
    } catch (e) {
      console.warn(`[a2ui] observer "${ observer.name }" failed`, e); // eslint-disable-line no-console
    }
  });
}

/** What the model learns about registered resources and actions, sent with each request. */
export function describeForModel() {
  return {
    resources: registry.dataSources.map((d) => ({
      kind: d.kind, description: d.description, owner: d.owner
    })),
    actions: registry.actions.map((a) => ({
      name: a.name, summary: a.description, context: a.context, rules: a.rules
    })),
  };
}

/** For tests only. */
export function resetA2uiRegistry() {
  registry.catalogs = [];
  registry.dataSources = [];
  registry.actions = [];
  registry.observers = [];
}
