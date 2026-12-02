import { buildResourceMap } from '../resource-map';

type Json = Record<string, any>;

const state = (name: string, error = false) => ({
  state: {
    name, error, transitioning: false
  }
});
const workload: Json = {
  kind:     'Deployment',
  metadata: {
    name: 'navidrome', namespace: 'a2ui-demo', ...state('active')
  },
  spec: {
    replicas: 1,
    selector: { matchLabels: { app: 'navidrome' } },
    template: {
      metadata: { labels: { app: 'navidrome' } },
      spec:     {
        containers: [{
          name: 'navidrome', envFrom: [{ secretRef: { name: 'navidrome-secrets' } }], env: [{ name: 'A', valueFrom: { configMapKeyRef: { name: 'nd-config', key: 'a' } } }]
        }],
        volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'navidrome-data' } }, { name: 'gone', persistentVolumeClaim: { claimName: 'navidrome-gone' } }],
      },
    },
  },
  status: { readyReplicas: 1 },
};
const services = [
  { metadata: { name: 'navidrome', ...state('active') }, spec: { selector: { app: 'navidrome' }, ports: [{ port: 4533, targetPort: 'http' }] } },
  { metadata: { name: 'other', ...state('active') }, spec: { selector: { app: 'other' } } },
  { metadata: { name: 'headless', ...state('active') }, spec: {} },
];
const ingresses = [
  { metadata: { name: 'navidrome', ...state('active') }, spec: { rules: [{ host: 'nd.example', http: { paths: [{ path: '/', backend: { service: { name: 'navidrome', port: { number: 4533 } } } }] } }] } },
  { metadata: { name: 'elsewhere', ...state('active') }, spec: { defaultBackend: { service: { name: 'other' } } } },
];
const pods = [
  {
    metadata: {
      name: 'navidrome-abc', labels: { app: 'navidrome' }, ...state('running')
    },
    spec:   { containers: [{ name: 'navidrome' }] },
    status: { containerStatuses: [{ ready: true, restartCount: 2 }] }
  },
  {
    metadata: {
      name: 'other-xyz', labels: { app: 'other' }, ...state('running')
    }
  },
];
const claims = [{ metadata: { name: 'navidrome-data', ...state('bound') }, status: { phase: 'Bound', capacity: { storage: '2Gi' } } }];

const graph = () => buildResourceMap({
  workload, services, ingresses, pods, claims
});

describe('buildResourceMap', () => {
  it('places each part of the app in its column', () => {
    expect(graph().nodes.map((n) => `${ n.column } ${ n.key }`)).toStrictEqual([
      'workload Deployment/navidrome',
      'pod Pod/navidrome-abc',
      'service Service/navidrome',
      'ingress Ingress/navidrome',
      'storage PersistentVolumeClaim/navidrome-data',
      'storage PersistentVolumeClaim/navidrome-gone',
      'storage ConfigMap/nd-config',
      'storage Secret/navidrome-secrets',
    ]);
  });

  it('connects Ingress to Service to workload to its parts', () => {
    expect(graph().edges).toContainEqual({ from: 'Ingress/navidrome', to: 'Service/navidrome' });
  });

  it('leaves out Services and Ingresses that route elsewhere', () => {
    const keys = graph().nodes.map((n) => n.key);

    expect(keys.filter((k) => ['Service/other', 'Service/headless', 'Ingress/elsewhere'].includes(k))).toStrictEqual([]);
  });

  it('marks a referenced PVC that does not exist as missing', () => {
    expect(graph().nodes.find((n) => n.key === 'PersistentVolumeClaim/navidrome-gone')).toMatchObject({ state: 'missing', error: true });
  });

  it('carries Steve\'s state and a short fact for each part', () => {
    const pod = graph().nodes.find((n) => n.kind === 'Pod');

    expect({ state: pod?.state, detail: pod?.detail }).toStrictEqual({ state: 'running', detail: '1/1 ready · 2 restarts' });
  });

  it('describes an Ingress by its host and path', () => {
    expect(graph().nodes.find((n) => n.kind === 'Ingress')?.detail).toBe('nd.example/');
  });

  it('names Secrets and ConfigMaps without state, since they are never read', () => {
    expect(graph().nodes.find((n) => n.kind === 'Secret')?.state).toBeUndefined();
  });
});
