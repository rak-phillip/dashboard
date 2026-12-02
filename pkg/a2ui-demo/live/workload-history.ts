type Json = Record<string, any>;

/**
 * "What changed before it broke": one timeline for a Deployment that merges its rollouts
 * (ReplicaSet revisions, with what each changed), edits to the ConfigMaps and Secrets it
 * references, warning events and container restarts. Built in the browser from reads made with
 * the user's own session. Environment values, Secret contents and container arguments are never
 * included, only names and the fact that they changed.
 */
export type HistoryEntryType = 'rollout' | 'config' | 'warning' | 'restart';

export interface HistoryEntry {
  time: string;
  type: HistoryEntryType;
  /** Short, human-readable: "Revision 3", "ConfigMap orders-config edited", the event reason. */
  title: string;
  /** What changed, the event message, or the termination reason. */
  detail: string;
  revision?: number;
  /** The previous revision, for a rollout that has one; a diff compares the two. */
  previousRevision?: number;
  /** The object it's about: `ReplicaSet/orders-7c9`, `ConfigMap/orders-config`, `Pod/orders-7c9-x2`. */
  object: string;
  count?: number;
}

export interface WorkloadHistory {
  kind: string;
  name: string;
  namespace: string;
  currentRevision?: number;
  /** Ready, updated and desired replicas, and whether the latest rollout stopped progressing. */
  status: { desired: number; ready: number; updated: number; rolloutStuck: boolean };
  /** Newest first, at most MAX_ENTRIES. */
  entries: HistoryEntry[];
  /**
   * A heuristic, not a verdict: the newest rollout or config edit that has a warning or restart
   * after it, and when that first warning happened.
   */
  suspect?: { time: string; title: string; object: string; firstProblem: string };
  truncated: boolean;
}

const MAX_ENTRIES = 40;
const MAX_TEXT = 300;
const MAX_CHANGES = 12;

export const REVISION_ANNOTATION = 'deployment.kubernetes.io/revision';
const CHANGE_CAUSE = 'kubernetes.io/change-cause';

const short = (text: unknown) => String(text ?? '').slice(0, MAX_TEXT);

export const revisionOf = (rs: Json) => {
  const n = Number(rs.metadata?.annotations?.[REVISION_ANNOTATION]);

  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Flattens an object to `path: scalar` pairs, so two copies compare field by field. */
function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (value === null || value === undefined) {
    return out;
  }
  if (typeof value !== 'object') {
    out[prefix] = String(value);

    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => flatten(item, `${ prefix }[${ item?.name ?? i }]`, out));

    return out;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix ? `${ prefix }.${ key }` : key, out);
  }

  return out;
}

function fieldChanges(label: string, before: unknown, after: unknown): string[] {
  const a = flatten(before, '', {});
  const b = flatten(after, '', {});
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

  return keys.filter((k) => a[k] !== b[k]).map((k) => `${ label }${ k ? `.${ k }` : '' }: ${ a[k] ?? '—' } → ${ b[k] ?? '—' }`);
}

const names = (list: Json[] | undefined) => (list ?? []).map((item) => String(item?.name ?? ''));

/** Name-only changes to a list of named things, for values that must not leave the browser. */
function nameChanges(label: string, before: Json[] | undefined, after: Json[] | undefined, valueOf: (item: Json) => unknown): string[] {
  const a = new Map((before ?? []).map((item) => [String(item?.name), JSON.stringify(valueOf(item))]));
  const b = new Map((after ?? []).map((item) => [String(item?.name), JSON.stringify(valueOf(item))]));
  const out: string[] = [];

  for (const name of b.keys()) {
    if (!a.has(name)) {
      out.push(`${ label } ${ name } added`);
    } else if (a.get(name) !== b.get(name)) {
      out.push(`${ label } ${ name } changed`);
    }
  }
  for (const name of a.keys()) {
    if (!b.has(name)) {
      out.push(`${ label } ${ name } removed`);
    }
  }

  return out;
}

/**
 * What one pod template changed from the previous one, field by field for images, ports, probes
 * and resources; by name only for environment variables, volumes and arguments.
 */
export function templateChanges(before: Json | undefined, after: Json | undefined): string[] {
  const prev: Json[] = before?.spec?.containers ?? [];
  const next: Json[] = after?.spec?.containers ?? [];
  const out: string[] = [];

  for (const container of next) {
    const old = prev.find((c) => c.name === container.name);
    const label = `container ${ container.name }`;

    if (!old) {
      out.push(`${ label } added`);
      continue;
    }
    out.push(
      ...fieldChanges(`${ label } image`, old.image, container.image),
      ...fieldChanges(`${ label } ports`, old.ports, container.ports),
      ...fieldChanges(`${ label } readinessProbe`, old.readinessProbe, container.readinessProbe),
      ...fieldChanges(`${ label } livenessProbe`, old.livenessProbe, container.livenessProbe),
      ...fieldChanges(`${ label } startupProbe`, old.startupProbe, container.startupProbe),
      ...fieldChanges(`${ label } resources`, old.resources, container.resources),
      ...nameChanges(`${ label } env`, old.env, container.env, (e) => e.value ?? e.valueFrom),
      ...nameChanges(`${ label } envFrom`, (old.envFrom ?? []).map((e: Json) => ({ name: e.configMapRef?.name ?? e.secretRef?.name })), (container.envFrom ?? []).map((e: Json) => ({ name: e.configMapRef?.name ?? e.secretRef?.name })), () => ''),
    );
    if (JSON.stringify(old.command ?? null) !== JSON.stringify(container.command ?? null) || JSON.stringify(old.args ?? null) !== JSON.stringify(container.args ?? null)) {
      out.push(`${ label } command or arguments changed`);
    }
  }
  for (const name of names(prev)) {
    if (!next.some((c) => c.name === name)) {
      out.push(`container ${ name } removed`);
    }
  }
  out.push(...nameChanges('volume', before?.spec?.volumes, after?.spec?.volumes, (v) => v));
  // A rollout restart changes only this annotation.
  const restartedAt = after?.metadata?.annotations?.['kubectl.kubernetes.io/restartedAt'];

  if (restartedAt && restartedAt !== before?.metadata?.annotations?.['kubectl.kubernetes.io/restartedAt']) {
    out.push('restarted (kubectl rollout restart)');
  }

  return out;
}

/** ConfigMap and Secret names a pod template reads, from env, envFrom and volumes. */
export function referencedConfig(template: Json | undefined): { configMaps: string[]; secrets: string[] } {
  const configMaps = new Set<string | undefined>();
  const secrets = new Set<string | undefined>();
  const spec = template?.spec ?? {};

  for (const c of [...(spec.containers ?? []), ...(spec.initContainers ?? [])]) {
    for (const e of c.envFrom ?? []) {
      configMaps.add(e.configMapRef?.name);
      secrets.add(e.secretRef?.name);
    }
    for (const e of c.env ?? []) {
      configMaps.add(e.valueFrom?.configMapKeyRef?.name);
      secrets.add(e.valueFrom?.secretKeyRef?.name);
    }
  }
  for (const v of spec.volumes ?? []) {
    configMaps.add(v.configMap?.name);
    secrets.add(v.secret?.secretName);
  }

  const sorted = (set: Set<string | undefined>) => [...set].filter((n): n is string => !!n).sort();

  return { configMaps: sorted(configMaps), secrets: sorted(secrets) };
}

/** When a ConfigMap or Secret was last written, from managedFields (Kubernetes keeps no older contents). */
export function lastModified(object: Json): string | undefined {
  const times = (object.metadata?.managedFields ?? []).map((f: Json) => f.time).filter(Boolean).sort();

  return times.at(-1) ?? object.metadata?.creationTimestamp;
}

export const ownedBy = (object: Json, owner: Json) => (object.metadata?.ownerReferences ?? []).some((ref: Json) => ref.uid === owner.metadata?.uid);

export interface HistoryInput {
  deployment: Json;
  /** Every ReplicaSet in the namespace; only those the Deployment owns are used. */
  replicaSets: Json[];
  pods: Json[];
  events: Json[];
  /** The referenced ConfigMaps and Secrets that could be read; contents are ignored. */
  configs: Json[];
}

export function buildWorkloadHistory({
  deployment, replicaSets, pods, events, configs
}: HistoryInput): WorkloadHistory {
  const owned = replicaSets.filter((rs) => ownedBy(rs, deployment) && revisionOf(rs) !== undefined)
    .sort((a, b) => (revisionOf(a) ?? 0) - (revisionOf(b) ?? 0));
  const ownedPods = pods.filter((pod) => owned.some((rs) => ownedBy(pod, rs)));
  const name = deployment.metadata?.name;
  const entries: HistoryEntry[] = [];

  owned.forEach((rs, i) => {
    const previous = owned[i - 1];
    const changes = previous ? templateChanges(previous.spec?.template, rs.spec?.template) : [];
    const cause = rs.metadata?.annotations?.[CHANGE_CAUSE];
    const shown = changes.slice(0, MAX_CHANGES);

    entries.push({
      time:             rs.metadata?.creationTimestamp,
      type:             'rollout',
      title:            `Revision ${ revisionOf(rs) }`,
      detail:           short([cause ? `"${ cause }"` : '', previous ? (shown.join('; ') || 'no pod template change found') : 'first revision', changes.length > shown.length ? `and ${ changes.length - shown.length } more` : ''].filter(Boolean).join(' — ')),
      revision:         revisionOf(rs),
      previousRevision: previous ? revisionOf(previous) : undefined,
      object:           `ReplicaSet/${ rs.metadata?.name }`,
    });
  });

  for (const config of configs) {
    const created = config.metadata?.creationTimestamp;
    const modified = lastModified(config);

    entries.push({
      time:   modified,
      type:   'config',
      title:  `${ config.kind } ${ config.metadata?.name } ${ modified && modified !== created ? 'edited' : 'created' }`,
      detail: config.kind === 'Secret' ? 'Secret contents are never read into the timeline' : 'Kubernetes records when a ConfigMap changed, not what it held before',
      object: `${ config.kind }/${ config.metadata?.name }`,
    });
  }

  const relevant = new Set([`Deployment/${ name }`, ...owned.map((rs) => `ReplicaSet/${ rs.metadata?.name }`), ...ownedPods.map((p) => `Pod/${ p.metadata?.name }`)]);

  for (const event of events) {
    const object = `${ event.involvedObject?.kind }/${ event.involvedObject?.name }`;

    if (event.type !== 'Warning' || !relevant.has(object)) {
      continue;
    }
    entries.push({
      time:   event.firstTimestamp ?? event.eventTime ?? event.metadata?.creationTimestamp,
      type:   'warning',
      title:  short(event.reason),
      detail: short(event.message),
      object,
      count:  event.count ?? 1,
    });
  }

  for (const pod of ownedPods) {
    for (const status of pod.status?.containerStatuses ?? []) {
      const last = status.lastState?.terminated;

      if (!status.restartCount || !last) {
        continue;
      }
      entries.push({
        time:   last.finishedAt ?? last.startedAt,
        type:   'restart',
        // Kubernetes keeps only the latest termination, so this is the last restart, not the first.
        title:  `${ status.name } last restarted`,
        detail: short(`${ last.reason ?? 'Terminated' }${ last.exitCode !== undefined ? ` (exit ${ last.exitCode })` : '' }; ${ status.restartCount } restarts so far; earlier restarts aren't kept`),
        object: `Pod/${ pod.metadata?.name }`,
        count:  status.restartCount,
      });
    }
  }

  const dated = entries.filter((e) => e.time).sort((a, b) => b.time.localeCompare(a.time));
  const problems = dated.filter((e) => e.type === 'warning' || e.type === 'restart');
  const suspectChange = dated.find((e) => (e.type === 'rollout' || e.type === 'config') && problems.some((p) => p.time >= e.time));
  const firstProblem = suspectChange ? problems.filter((p) => p.time >= suspectChange.time).at(-1) : undefined;
  const progressing = (deployment.status?.conditions ?? []).find((c: Json) => c.type === 'Progressing');

  return {
    kind:            'Deployment',
    name,
    namespace:       deployment.metadata?.namespace,
    currentRevision: Number(deployment.metadata?.annotations?.[REVISION_ANNOTATION]) || undefined,
    status:          {
      desired:      deployment.spec?.replicas ?? 0,
      ready:        deployment.status?.readyReplicas ?? 0,
      updated:      deployment.status?.updatedReplicas ?? 0,
      rolloutStuck: progressing?.status === 'False',
    },
    entries: dated.slice(0, MAX_ENTRIES),
    suspect: suspectChange && firstProblem ? {
      time: suspectChange.time, title: suspectChange.title, object: suspectChange.object, firstProblem: firstProblem.time
    } : undefined,
    truncated: dated.length > MAX_ENTRIES,
  };
}

const MASK = '••••••';

/** A pod template copy for a diff: environment values and arguments masked, the pod-template-hash label dropped. */
export function maskTemplate(template: Json | undefined): Json {
  const copy: Json = JSON.parse(JSON.stringify(template ?? {}));

  delete copy.metadata?.labels?.['pod-template-hash'];
  for (const c of [...(copy.spec?.containers ?? []), ...(copy.spec?.initContainers ?? [])]) {
    for (const e of c.env ?? []) {
      if (e.value !== undefined) {
        e.value = MASK;
      }
    }
    if (c.command) {
      c.command = c.command.map(() => MASK);
    }
    if (c.args) {
      c.args = c.args.map(() => MASK);
    }
  }

  return copy;
}

export type RevisionDiff =
  | { ok: true; name: string; from: number; to: number; before: Json; after: Json }
  | { ok: false; reason: 'notFound' | 'noPrevious' };

/** The masked pod templates of two revisions of a Deployment, for a side-by-side diff. */
export function revisionDiff(deployment: Json, replicaSets: Json[], revision: number, previousRevision?: number): RevisionDiff {
  const owned = replicaSets.filter((rs) => ownedBy(rs, deployment));
  const byRevision = (n: number) => owned.find((rs) => revisionOf(rs) === n);
  const target = byRevision(revision);

  if (!target) {
    return { ok: false, reason: 'notFound' };
  }

  const earlier = owned.map(revisionOf).filter((n): n is number => n !== undefined && n < revision).sort((a, b) => b - a);
  const from = previousRevision ?? earlier[0];
  const previous = from === undefined ? undefined : byRevision(from);

  if (from === undefined || !previous) {
    return { ok: false, reason: from === undefined ? 'noPrevious' : 'notFound' };
  }

  return {
    ok: true, name: deployment.metadata?.name, from, to: revision, before: maskTemplate(previous.spec?.template), after: maskTemplate(target.spec?.template)
  };
}
