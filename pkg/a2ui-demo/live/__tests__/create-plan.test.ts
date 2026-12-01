import { CREATED_BY_LABEL, planCreate, type CreatePlan } from '../create-plan';
import { applyCreate, dryRunCreate } from '../apply-create';

const FORM = {
  name: 'web', image: 'nginxinc/nginx-unprivileged:1.27-alpine', replicas: '2', port: '8080', expose: ['yes']
};

function valid(context: Record<string, unknown> = FORM): Extract<CreatePlan, { ok: true }> {
  const plan = planCreate(context, 'a2ui-demo');

  if (!plan.ok) {
    throw new Error(`expected a valid plan, got ${ plan.reason }`);
  }

  return plan;
}

describe('planCreate', () => {
  it('builds a Deployment and a Service in the given namespace', () => {
    const plan = valid();

    expect(plan.resources.map((r) => `${ r.kind } ${ r.metadata.namespace }/${ r.metadata.name }`)).toStrictEqual(['Deployment a2ui-demo/web', 'Service a2ui-demo/web']);
  });

  it('ignores a namespace sent by the agent', () => {
    const plan = valid({ ...FORM, namespace: 'kube-system' });

    expect(plan.resources.map((r) => r.metadata.namespace)).toStrictEqual(['a2ui-demo', 'a2ui-demo']);
  });

  it('fills the Deployment template from the form values', () => {
    const [deployment] = valid().resources;

    expect({
      replicas:  deployment.spec.replicas,
      selector:  deployment.spec.selector,
      container: deployment.spec.template.spec.containers[0],
      labels:    deployment.metadata.labels,
    }).toStrictEqual({
      replicas:  2,
      selector:  { matchLabels: { app: 'web' } },
      container: {
        name:           'web',
        image:          'nginxinc/nginx-unprivileged:1.27-alpine',
        ports:          [{ name: 'http', containerPort: 8080 }],
        readinessProbe: { tcpSocket: { port: 8080 }, periodSeconds: 5 },
      },
      labels: { app: 'web', [CREATED_BY_LABEL]: 'a2ui-demo' },
    });
  });

  it('points the Service at the container port', () => {
    const service = valid().resources[1];

    expect(service.spec).toStrictEqual({
      type:     'ClusterIP',
      selector: { app: 'web' },
      ports:    [{
        name: 'http', port: 80, targetPort: 8080, protocol: 'TCP'
      }],
    });
  });

  it.each([
    [['no'], 1],
    [false, 1],
    [undefined, 1],
    [true, 2],
    ['yes', 2],
  ])('expose %p creates %p resource(s)', (expose, count) => {
    expect(valid({ ...FORM, expose }).resources).toHaveLength(count);
  });

  it('leaves out ports and the probe without a container port', () => {
    const plan = valid({
      ...FORM, port: '', expose: ['no']
    });

    expect(plan.resources[0].spec.template.spec.containers[0]).toStrictEqual({ name: 'web', image: FORM.image });
  });

  it('defaults to one replica', () => {
    const { replicas, ...rest } = FORM;

    expect(valid(rest).spec.replicas).toBe(1);
  });

  it.each([
    ['no form values', null, 'notObject'],
    ['an uppercase name', { ...FORM, name: 'Web' }, 'invalidName'],
    ['a name with a slash', { ...FORM, name: 'web/x' }, 'invalidName'],
    ['a 64-character name', { ...FORM, name: `a${ 'b'.repeat(63) }` }, 'invalidName'],
    ['an empty image', { ...FORM, image: '' }, 'invalidImage'],
    ['an image with spaces', { ...FORM, image: 'nginx; rm -rf /' }, 'invalidImage'],
    ['zero replicas', { ...FORM, replicas: 0 }, 'invalidReplicas'],
    ['eleven replicas', { ...FORM, replicas: 11 }, 'invalidReplicas'],
    ['fractional replicas', { ...FORM, replicas: '1.5' }, 'invalidReplicas'],
    ['port 70000', { ...FORM, port: 70000 }, 'invalidPort'],
    ['a named port', { ...FORM, port: 'http' }, 'invalidPort'],
    ['expose without a port', {
      ...FORM, port: '', expose: ['yes']
    }, 'portRequired'],
  ])('rejects %s', (_label, context, reason) => {
    expect(planCreate(context, 'a2ui-demo')).toStrictEqual({ ok: false, reason });
  });
});

describe('dryRunCreate and applyCreate', () => {
  it('dry-runs every resource without counting any as created', async() => {
    const post = jest.fn(async(_type: string, manifest: Record<string, any>, _options: { dryRun: boolean }) => ({ ...manifest, metadata: { ...manifest.metadata, uid: 'x' } }));
    const result = await dryRunCreate(post, valid());

    expect({ calls: post.mock.calls.map(([type, , options]) => [type, options]), ok: result.ok }).toStrictEqual({ calls: [['apps.deployment', { dryRun: true }], ['service', { dryRun: true }]], ok: true });
  });

  it('reports which resources were created before a later one failed', async() => {
    const post = jest.fn()
      .mockResolvedValueOnce({ metadata: { generation: 1 } })
      .mockRejectedValueOnce({ _status: 409, message: 'services "web" already exists' });

    expect(await applyCreate(post, valid())).toStrictEqual({
      ok: false, kind: 'exists', message: 'services "web" already exists', resource: 'Service/web', created: ['Deployment/web']
    });
  });

  it.each([
    [403, 'forbidden'],
    [422, 'invalid'],
    [500, 'error'],
  ])('maps HTTP %p to %p', async(status, kind) => {
    const post = jest.fn().mockRejectedValue({ _status: status, message: 'nope' });
    const result = await applyCreate(post, valid({ ...FORM, expose: ['no'] }));

    expect(!result.ok && result.kind).toBe(kind);
  });
});
