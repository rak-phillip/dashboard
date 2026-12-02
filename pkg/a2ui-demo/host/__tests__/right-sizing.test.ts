import { formatQuantity, roundUp, sizingRows, type SizingPeak } from '../right-sizing';

type Json = Record<string, any>;

const NOW = Date.parse('2026-12-02T18:00:00Z');

function workload(resources: Json = {}): Json {
  return {
    kind:     'Deployment',
    metadata: { name: 'orders', namespace: 'a2ui-demo' },
    spec:     { selector: { matchLabels: { app: 'orders' } }, template: { spec: { containers: [{ name: 'orders', resources }] } } },
  };
}

function metrics(cpu: string, memory: string, timestamp = '2026-12-02T18:00:00Z', pod = 'orders-a'): Json {
  return {
    metadata: { name: pod, labels: { app: 'orders' } }, timestamp, containers: [{ name: 'orders', usage: { cpu, memory } }]
  };
}

const rowFor = (rows: Json[], metric: string) => rows.find((r) => r.metric === metric) as Json;

describe('formatQuantity and roundUp', () => {
  it.each([
    [0.123, 'cpu', '123m'],
    [1.5, 'cpu', '1500m'],
    [100 * 1024 ** 2, 'memory', '100Mi'],
  ])('formats %s %s as %s', (value, metric, expected) => {
    expect(formatQuantity(value, metric as 'cpu' | 'memory')).toBe(expected);
  });

  it.each([
    [0.001, 'cpu', '10m'],
    [0.101, 'cpu', '105m'],
    [1024 ** 2, 'memory', '32Mi'],
    [41 * 1024 ** 2, 'memory', '48Mi'],
  ])('rounds %s %s up to %s', (value, metric, expected) => {
    expect(formatQuantity(roundUp(value, metric as 'cpu' | 'memory'), metric as 'cpu' | 'memory')).toBe(expected);
  });
});

describe('sizingRows', () => {
  it('gives one row per container and metric', () => {
    expect(sizingRows(workload(), [metrics('50m', '40Mi')], new Map(), NOW).map((r) => r.label)).toStrictEqual(['orders · CPU', 'orders · Memory']);
  });

  it('suggests a request with headroom when none is set', () => {
    const row = rowFor(sizingRows(workload(), [metrics('80m', '40Mi')], new Map(), NOW), 'cpu');

    expect([row.verdict, row.resource, row.suggested, row.canApply]).toStrictEqual(['No request set', 'requests.cpu', '100m', true]);
  });

  it('suggests a larger request when use exceeds it', () => {
    const row = rowFor(sizingRows(workload({ requests: { cpu: '50m' } }), [metrics('80m', '40Mi')], new Map(), NOW), 'cpu');

    expect([row.verdict, row.suggested]).toStrictEqual(['Uses more than it requests', '100m']);
  });

  it('suggests a smaller request when use is far below it', () => {
    const row = rowFor(sizingRows(workload({ requests: { memory: '512Mi' } }), [metrics('80m', '40Mi')], new Map(), NOW), 'memory');

    expect([row.verdict, row.suggested]).toStrictEqual(['Requests more than it uses', '56Mi']);
  });

  it('warns about a memory limit close to the peak and suggests raising the limit', () => {
    const row = rowFor(sizingRows(workload({ requests: { memory: '32Mi' }, limits: { memory: '64Mi' } }), [metrics('80m', '60Mi')], new Map(), NOW), 'memory');

    expect([row.verdict, row.resource, row.suggested]).toStrictEqual(['Near its limit: risks an OOM kill', 'limits.memory', '96Mi']);
  });

  it('offers nothing when the request fits', () => {
    const row = rowFor(sizingRows(workload({ requests: { cpu: '100m' } }), [metrics('80m', '40Mi')], new Map(), NOW), 'cpu');

    expect([row.verdict, row.canApply, row.unhealthy]).toStrictEqual(['About right', false, false]);
  });

  it('never suggests a request above the limit', () => {
    const row = rowFor(sizingRows(workload({ requests: { cpu: '50m' }, limits: { cpu: '100m' } }), [metrics('85m', '40Mi')], new Map(), NOW), 'cpu');

    expect(row.suggested).toBe('100m');
  });

  it('sizes for the busiest pod, not the total', () => {
    const row = rowFor(sizingRows(workload(), [metrics('20m', '40Mi', undefined, 'a'), metrics('80m', '40Mi', undefined, 'b')], new Map(), NOW), 'cpu');

    expect(row.usage).toBe('80m');
  });

  it('keeps the peak across readings while use falls', () => {
    const peaks = new Map<string, SizingPeak>();

    sizingRows(workload(), [metrics('80m', '40Mi', '2026-12-02T18:00:00Z')], peaks, NOW);
    const row = rowFor(sizingRows(workload(), [metrics('20m', '40Mi', '2026-12-02T18:00:30Z')], peaks, NOW + 60000), 'cpu');

    expect([row.usage, row.peak, row.samples]).toStrictEqual(['20m', '80m', 2]);
  });

  it('counts a measurement once when metrics-server has not measured again', () => {
    const peaks = new Map<string, SizingPeak>();

    sizingRows(workload(), [metrics('80m', '40Mi')], peaks, NOW);

    expect(rowFor(sizingRows(workload(), [metrics('80m', '40Mi')], peaks, NOW), 'cpu').samples).toBe(1);
  });

  it('says so when there are no metrics yet', () => {
    const row = rowFor(sizingRows(workload(), [], new Map(), NOW), 'cpu');

    expect([row.usage, row.verdict, row.canApply]).toStrictEqual(['—', 'No metrics yet', false]);
  });
});

describe('the Sizing query', () => {
  it('reads the workload and its pod metrics', async() => {
    const { createQueryResolver } = await import('../query');
    const { effectScope } = await import('vue');
    const get = jest.fn(() => Promise.resolve(workload()));
    const scope = effectScope();
    const query = scope.run(() => createQueryResolver(get, () => Promise.resolve([metrics('80m', '40Mi')]))({
      kind: 'Sizing', namespace: 'a2ui-demo', relatedKind: 'Deployment', relatedName: 'orders'
    }));

    await new Promise((resolve) => setTimeout(resolve, 0));
    scope.stop();

    expect(query?.rows.value?.map((r) => r.advice)).toStrictEqual(['No request set: request 100m', 'No request set: request 56Mi']);
  });
});
