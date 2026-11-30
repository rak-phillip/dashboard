type Json = Record<string, any>;

/**
 * Turns the values from an agent-generated creation form into Kubernetes
 * manifests. The agent never writes YAML: Dashboard fills a fixed template
 * (one Deployment, optionally one ClusterIP Service) in the user's namespace,
 * after validating every value.
 */
export type CreateRejection = 'notObject' | 'invalidName' | 'invalidImage' | 'invalidReplicas' | 'invalidPort' | 'portRequired';

export interface CreateSpec {
  name: string;
  namespace: string;
  image: string;
  replicas: number;
  containerPort?: number;
  expose: boolean;
}

export type CreatePlan =
  | {
      ok: true;
      spec: CreateSpec;
      /** In creation order: the Deployment, then the Service if exposed. */
      resources: Json[];
      /** Kubernetes' dry-run results, once validated, in the same order. */
      dryRun?: Json[];
    }
  | { ok: false; reason: CreateRejection };

export const CREATED_BY_LABEL = 'a2ui.rancher.io/created-by';

const NAME = /^[a-z]([-a-z0-9]{0,61}[a-z0-9])?$/;
const IMAGE = /^(?:[a-zA-Z0-9.-]+(?::\d+)?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;
const MAX_REPLICAS = 10;

function integer(value: unknown): number | undefined {
  const text = String(Array.isArray(value) ? value[0] ?? '' : value ?? '').trim();

  return /^\d+$/.test(text) ? Number(text) : undefined;
}

/** A ChoicePicker value is a string list; a checkbox or field may send a boolean or text. */
function yes(value: unknown): boolean {
  const first = Array.isArray(value) ? value[0] : value;

  return first === true || ['yes', 'true', 'expose'].includes(String(first ?? '').toLowerCase());
}

export function planCreate(context: unknown, namespace: string): CreatePlan {
  if (!context || typeof context !== 'object') {
    return { ok: false, reason: 'notObject' };
  }

  const ctx = context as Json;
  const name = String(ctx.name ?? '').trim();
  const image = String(ctx.image ?? '').trim();
  const replicas = integer(ctx.replicas ?? 1);
  const portText = String(ctx.port ?? '').trim();
  const containerPort = portText === '' ? undefined : integer(portText);
  const expose = yes(ctx.expose);

  if (!NAME.test(name)) {
    return { ok: false, reason: 'invalidName' };
  }
  if (!image || image.length > 255 || !IMAGE.test(image)) {
    return { ok: false, reason: 'invalidImage' };
  }
  if (replicas === undefined || replicas < 1 || replicas > MAX_REPLICAS) {
    return { ok: false, reason: 'invalidReplicas' };
  }
  if (portText !== '' && (containerPort === undefined || containerPort < 1 || containerPort > 65535)) {
    return { ok: false, reason: 'invalidPort' };
  }
  if (expose && containerPort === undefined) {
    return { ok: false, reason: 'portRequired' };
  }

  const labels = { app: name, [CREATED_BY_LABEL]: 'a2ui-demo' };
  const deployment = {
    apiVersion: 'apps/v1',
    kind:       'Deployment',
    metadata:   {
      name, namespace, labels
    },
    spec: {
      replicas,
      selector: { matchLabels: { app: name } },
      template: {
        metadata: { labels: { app: name } },
        spec:     {
          containers: [{
            name,
            image,
            ...(containerPort ? {
              ports:          [{ name: 'http', containerPort }],
              readinessProbe: { tcpSocket: { port: containerPort }, periodSeconds: 5 },
            } : {}),
          }],
        },
      },
    },
  };
  const service = expose ? {
    apiVersion: 'v1',
    kind:       'Service',
    metadata:   {
      name, namespace, labels
    },
    spec: {
      type:     'ClusterIP',
      selector: { app: name },
      ports:    [{
        name: 'http', port: 80, targetPort: containerPort, protocol: 'TCP'
      }],
    },
  } : undefined;

  return {
    ok:   true,
    spec: {
      name, namespace, image, replicas, containerPort, expose
    },
    resources: service ? [deployment, service] : [deployment],
  };
}
