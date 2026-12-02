import { effectScope } from 'vue';
import { createVolumeResolver, readVolume } from '../volume-usage';

const summary = {
  node: { fs: { usedBytes: 500, capacityBytes: 1000 } },
  pods: [
    {
      podRef: { namespace: 'a2ui-demo', name: 'notes-1' },
      volume: [{
        pvcRef: { name: 'notes-data' }, usedBytes: 500, capacityBytes: 1000
      }]
    },
    {
      podRef: { namespace: 'a2ui-demo', name: 'db-1' },
      volume: [{
        pvcRef: { name: 'db-data' }, usedBytes: 20, capacityBytes: 100
      }]
    },
    {
      podRef: { namespace: 'other', name: 'x' },
      volume: [{
        pvcRef: { name: 'notes-data' }, usedBytes: 1, capacityBytes: 2
      }]
    },
  ],
};

describe('readVolume', () => {
  it('reads a volume\'s own usage', () => {
    expect(readVolume(summary, 'a2ui-demo', 'db-data')).toStrictEqual({
      usedBytes: 20, capacityBytes: 100, scope: 'volume'
    });
  });

  it('recognizes a host-path volume by the node\'s figures', () => {
    expect(readVolume(summary, 'a2ui-demo', 'notes-data')?.scope).toBe('node');
  });

  it('ignores other namespaces', () => {
    expect(readVolume(summary, 'other', 'db-data')).toBeUndefined();
  });
});

describe('createVolumeResolver', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const pods = { data: [{ status: { phase: 'Running' }, spec: { nodeName: 'node-1', volumes: [{ persistentVolumeClaim: { claimName: 'db-data' } }] } }] };

  it('reads the kubelet of the node running a pod that mounts the claim', async() => {
    const nodeStats = jest.fn(() => Promise.resolve(summary));
    const scope = effectScope();
    const volume = scope.run(() => createVolumeResolver(() => Promise.resolve(pods), nodeStats, 60_000)({ namespace: 'a2ui-demo', claim: 'db-data' }));

    await flush();
    scope.stop();

    expect({ nodes: nodeStats.mock.calls, used: volume?.reading.value?.usedBytes }).toStrictEqual({ nodes: [['node-1']], used: 20 });
  });

  it('says so when no running pod mounts the claim', async() => {
    const scope = effectScope();
    const volume = scope.run(() => createVolumeResolver(() => Promise.resolve({ data: [] }), jest.fn(), 60_000)({ namespace: 'a2ui-demo', claim: 'db-data' }));

    await flush();
    scope.stop();

    expect(volume?.error.value).toBe('notMounted');
  });

  it('rejects an invalid claim name without reading', () => {
    const get = jest.fn();
    const volume = createVolumeResolver(get, jest.fn())({ namespace: 'a2ui-demo', claim: 'Bad Name' });

    expect({ error: !!volume.error.value, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });
});
