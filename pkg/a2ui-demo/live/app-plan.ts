import { CREATED_BY_LABEL } from './create-plan';

type Json = Record<string, any>;

/**
 * A small app spec, after the Guided App design note: enough to describe a self-hosted app
 * such as Navidrome, Gitea or Vaultwarden (an image, ports, settings, secret settings and
 * storage). The agent fills it from what it knows about the image and the user edits it in an
 * agent-generated form; Dashboard validates it and compiles it into resources. The agent never
 * writes YAML and never sees a secret value.
 */
export interface AppSpec {
  name: string;
  image: string;
  replicas: number;
  ports: { name: string; port: number }[];
  /** The name of the port that serves a browser UI, exposed through an Ingress. */
  web?: string;
  env: { name: string; value: string }[];
  /** Settings whose values the user types into a SecretField; only their names reach the agent. */
  secrets: { name: string }[];
  storage: { path: string; size: string; persistent: boolean }[];
}

export type AppRejection =
  | 'notObject' | 'invalidName' | 'invalidImage' | 'invalidReplicas' | 'invalidPorts' | 'invalidWeb'
  | 'invalidEnv' | 'invalidSecrets' | 'duplicateSetting' | 'invalidStorage' | 'tooMany' | 'secretMissing';

/** One rule Dashboard applied while compiling, shown in the review so the user sees why each resource exists. */
export interface AppRule {
  key: 'labels' | 'secret' | 'persistent' | 'recreate' | 'scratch' | 'service' | 'ingress' | 'noIngressDomain';
  params: Record<string, string | number>;
}

export type AppPlan =
  | {
      ok: true;
      kind: 'app';
      spec: AppSpec & { namespace: string };
      /** In creation order: Secret, PVCs, Deployment, Service, Ingress. */
      resources: Json[];
      rules: AppRule[];
      /** Where the web UI will answer, when the app has one and an ingress domain is configured. */
      url?: string;
      dryRun?: Json[];
    }
  | { ok: false; kind: 'app'; reason: AppRejection; detail?: string };

export interface CompileOptions {
  namespace: string;
  /** Values typed into SecretFields, by setting name. Never sent to the agent. */
  secretValues: Record<string, string>;
  /** Public DNS suffix for generated Ingress hosts, for example 34.222.0.206.nip.io. */
  ingressDomain?: string;
}

const NAME = /^[a-z]([-a-z0-9]{0,40}[a-z0-9])?$/;
const PORT_NAME = /^[a-z]([-a-z0-9]{0,13}[a-z0-9])?$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const IMAGE = /^(?:[a-zA-Z0-9.-]+(?::\d+)?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;
const SIZE = /^([1-9]\d{0,3})(Mi|Gi)$/;
const PATH = /^\/[A-Za-z0-9._\-/]{0,200}$/;
const LIMITS = {
  replicas: 10, ports: 5, env: 30, secrets: 10, storage: 5, valueLength: 4096, sizeGi: 100
};

const fail = (reason: AppRejection, detail?: string): AppPlan => ({
  ok: false, kind: 'app', reason, detail
});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : []);
const integer = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());

  return Number.isInteger(n) ? n : undefined;
};
const sizeInGi = (size: string) => {
  const [, amount, unit] = size.match(SIZE) ?? [];

  return unit === 'Gi' ? Number(amount) : Number(amount) / 1024;
};
// A volume or resource name from a path: /config/data → config-data.
const slug = (path: string) => path.replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 30)
  .replace(/-+$/, '') || 'root';

/** Reads and validates the agent's (and user's) spec; rejects anything outside the limits. */
export function readAppSpec(value: unknown): { ok: true; spec: AppSpec } | { ok: false; reason: AppRejection; detail?: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'notObject' };
  }

  const raw = value as Json;
  const name = String(raw.name ?? '').trim();
  const image = String(raw.image ?? '').trim();
  const replicas = integer(raw.replicas ?? 1);
  const ports = list(raw.ports).map((p) => ({ name: String(p.name ?? '').trim(), port: integer(p.port) as number }));
  const env = list(raw.env).map((e) => ({ name: String(e.name ?? '').trim(), value: String(e.value ?? '') }));
  const secrets = list(raw.secrets).map((s) => ({ name: String(s.name ?? '').trim() }));
  const storage = list(raw.storage).map((s) => ({
    path: String(s.path ?? '').trim(), size: String(s.size ?? '').trim(), persistent: s.persistent !== false && s.persistent !== 'false' && s.persistent !== 'no'
  }));
  const web = raw.web ? String(raw.web).trim() : undefined;

  if (!NAME.test(name)) {
    return {
      ok: false, reason: 'invalidName', detail: name
    };
  }
  if (!image || image.length > 255 || !IMAGE.test(image)) {
    return {
      ok: false, reason: 'invalidImage', detail: image
    };
  }
  if (replicas === undefined || replicas < 1 || replicas > LIMITS.replicas) {
    return { ok: false, reason: 'invalidReplicas' };
  }
  if (ports.length > LIMITS.ports || env.length > LIMITS.env || secrets.length > LIMITS.secrets || storage.length > LIMITS.storage) {
    return { ok: false, reason: 'tooMany' };
  }

  const badPort = ports.find((p) => !PORT_NAME.test(p.name) || !p.port || p.port < 1 || p.port > 65535);

  if (badPort || new Set(ports.map((p) => p.name)).size !== ports.length || new Set(ports.map((p) => p.port)).size !== ports.length) {
    return {
      ok: false, reason: 'invalidPorts', detail: badPort?.name
    };
  }
  if (web !== undefined && !ports.some((p) => p.name === web)) {
    return {
      ok: false, reason: 'invalidWeb', detail: web
    };
  }

  const badEnv = env.find((e) => !ENV_NAME.test(e.name) || e.value.length > LIMITS.valueLength);

  if (badEnv) {
    return {
      ok: false, reason: 'invalidEnv', detail: badEnv.name
    };
  }

  const badSecret = secrets.find((s) => !ENV_NAME.test(s.name));

  if (badSecret) {
    return {
      ok: false, reason: 'invalidSecrets', detail: badSecret.name
    };
  }

  const settings = [...env, ...secrets].map((s) => s.name);

  if (new Set(settings).size !== settings.length) {
    return { ok: false, reason: 'duplicateSetting' };
  }

  const badStorage = storage.find((s) => !PATH.test(s.path) || s.path.split('/').includes('..') || !SIZE.test(s.size) || sizeInGi(s.size) > LIMITS.sizeGi);

  if (badStorage || new Set(storage.map((s) => s.path)).size !== storage.length || new Set(storage.map((s) => slug(s.path))).size !== storage.length) {
    return {
      ok: false, reason: 'invalidStorage', detail: badStorage?.path
    };
  }

  return {
    ok:   true,
    spec: {
      name, image, replicas, ports, web, env, secrets, storage
    }
  };
}

/** Compiles a valid spec into resources, with the cross-resource rules built in. */
export function compileApp(value: unknown, options: CompileOptions): AppPlan {
  const read = readAppSpec(value);

  if (!read.ok) {
    return fail(read.reason, read.detail);
  }

  const { spec } = read;
  const { namespace } = options;
  const missing = spec.secrets.find((s) => !options.secretValues[s.name]);

  if (missing) {
    return fail('secretMissing', missing.name);
  }

  const labels = { app: spec.name, [CREATED_BY_LABEL]: 'a2ui-demo' };
  const meta = (name: string) => ({
    name, namespace, labels
  });
  const rules: AppRule[] = [{ key: 'labels', params: { namespace, name: spec.name } }];
  const resources: Json[] = [];
  const secretName = `${ spec.name }-secrets`;

  if (spec.secrets.length) {
    resources.push({
      apiVersion: 'v1',
      kind:       'Secret',
      metadata:   meta(secretName),
      type:       'Opaque',
      stringData: Object.fromEntries(spec.secrets.map((s) => [s.name, options.secretValues[s.name]])),
    });
    rules.push({ key: 'secret', params: { name: secretName, keys: spec.secrets.map((s) => s.name).join(', ') } });
  }

  const volumes: Json[] = [];
  const mounts: Json[] = [];

  spec.storage.forEach(({ path, size, persistent }) => {
    const volume = slug(path);

    mounts.push({ name: volume, mountPath: path });
    if (persistent) {
      const claim = `${ spec.name }-${ volume }`;

      resources.push({
        apiVersion: 'v1',
        kind:       'PersistentVolumeClaim',
        metadata:   meta(claim),
        spec:       { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: size } } },
      });
      volumes.push({ name: volume, persistentVolumeClaim: { claimName: claim } });
      rules.push({
        key:    'persistent',
        params: {
          path, size, claim
        }
      });
    } else {
      volumes.push({ name: volume, emptyDir: { sizeLimit: size } });
      rules.push({ key: 'scratch', params: { path, size } });
    }
  });

  const persistent = spec.storage.some((s) => s.persistent);

  if (persistent) {
    rules.push({ key: 'recreate', params: {} });
  }

  resources.push({
    apiVersion: 'apps/v1',
    kind:       'Deployment',
    metadata:   meta(spec.name),
    spec:       {
      replicas: spec.replicas,
      // A ReadWriteOnce volume can't be shared by the old and new pod during a rolling update.
      strategy: { type: persistent ? 'Recreate' : 'RollingUpdate' },
      selector: { matchLabels: { app: spec.name } },
      template: {
        metadata: { labels: { app: spec.name } },
        spec:     {
          containers: [{
            name:  spec.name,
            image: spec.image,
            ...(spec.ports.length ? { ports: spec.ports.map((p) => ({ name: p.name, containerPort: p.port })) } : {}),
            env:   [
              ...spec.env.map((e) => ({ name: e.name, value: e.value })),
              ...spec.secrets.map((s) => ({ name: s.name, valueFrom: { secretKeyRef: { name: secretName, key: s.name } } })),
            ],
            ...(mounts.length ? { volumeMounts: mounts } : {}),
          }],
          ...(volumes.length ? { volumes } : {}),
        },
      },
    },
  });

  if (spec.ports.length) {
    resources.push({
      apiVersion: 'v1',
      kind:       'Service',
      metadata:   meta(spec.name),
      spec:       {
        type:     'ClusterIP',
        selector: { app: spec.name },
        ports:    spec.ports.map((p) => ({
          name: p.name, port: p.port, targetPort: p.name
        })),
      },
    });
    rules.push({ key: 'service', params: { ports: spec.ports.map((p) => `${ p.name } ${ p.port }`).join(', ') } });
  }

  let url: string | undefined;

  if (spec.web && options.ingressDomain) {
    const host = `${ spec.name }.${ namespace }.${ options.ingressDomain }`;

    resources.push({
      apiVersion: 'networking.k8s.io/v1',
      kind:       'Ingress',
      metadata:   meta(spec.name),
      spec:       {
        rules: [{
          host,
          http: {
            paths: [{
              path: '/', pathType: 'Prefix', backend: { service: { name: spec.name, port: { name: spec.web } } }
            }]
          }
        }]
      },
    });
    url = `http://${ host }/`;
    rules.push({ key: 'ingress', params: { host, port: spec.web } });
  } else if (spec.web) {
    rules.push({ key: 'noIngressDomain', params: { port: spec.web } });
  }

  return {
    ok: true, kind: 'app', spec: { ...spec, namespace }, resources, rules, url
  };
}

/** Whether a plan came from an app spec (review_app) rather than the fixed template (review_create). */
export function isAppPlan(plan: { ok: boolean } | undefined): plan is AppPlan {
  return !!plan && 'kind' in plan && plan.kind === 'app';
}

/** A copy of a resource safe to show: Secret values replaced, keys kept. */
export function redactSecret(resource: Json): Json {
  if (resource?.kind !== 'Secret') {
    return resource;
  }

  const mask = (values?: Json) => (values ? Object.fromEntries(Object.keys(values).map((key) => [key, '••••••'])) : undefined);
  const { data, stringData, ...rest } = resource;

  return {
    ...rest,
    ...(data ? { data: mask(data) } : {}),
    ...(stringData ? { stringData: mask(stringData) } : {}),
  };
}
