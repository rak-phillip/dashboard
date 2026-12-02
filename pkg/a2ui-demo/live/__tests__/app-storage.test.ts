import { buildAppStorage } from '../app-storage';

type Json = Record<string, any>;

const workload = (strategy?: string, mounts: Json[] = [{ name: 'data', mountPath: '/data' }]): Json => ({
  kind:     'Deployment',
  metadata: { name: 'notes', namespace: 'a2ui-demo' },
  spec:     {
    replicas: 1,
    ...(strategy ? { strategy: { type: strategy } } : {}),
    template: {
      spec: {
        containers: [{ name: 'notes', volumeMounts: mounts }],
        volumes:    [
          { name: 'data', persistentVolumeClaim: { claimName: 'notes-data' } },
          { name: 'uploads', persistentVolumeClaim: { claimName: 'notes-uploads' } },
          { name: 'config', configMap: { name: 'notes-config' } },
        ],
      },
    },
  },
});
const claim = (name: string, pv: string, phase = 'Bound'): Json => ({
  metadata: { name },
  spec:     {
    accessModes: ['ReadWriteOnce'], storageClassName: 'local-path', volumeName: pv, resources: { requests: { storage: '1Gi' } }
  },
  status: { phase, capacity: { storage: '1Gi' } },
});
const pv = (name: string, reclaim = 'Delete'): Json => ({ metadata: { name }, spec: { persistentVolumeReclaimPolicy: reclaim, storageClassName: 'local-path' } });
const localPath = {
  metadata: { name: 'local-path' }, provisioner: 'rancher.io/local-path', reclaimPolicy: 'Delete'
};
const stats = [{
  volume: [{
    name: 'data', pvcRef: { name: 'notes-data' }, usedBytes: 100, capacityBytes: 1000
  }]
}];

const storage = (w: Json = workload(), reclaim = 'Delete') => buildAppStorage({
  workload: w, claims: [claim('notes-data', 'pv-1'), claim('notes-uploads', 'pv-2')], volumes: [pv('pv-1', reclaim), pv('pv-2', reclaim)], storageClasses: [localPath], podStats: stats
});

describe('buildAppStorage', () => {
  it('lists each volume with its claim, policy and mounts', () => {
    const data = storage().volumes[0];

    expect({
      claim: data.claim, reclaim: data.reclaimPolicy, modes: data.accessModes, mounts: data.mounts, provisioner: data.provisioner
    }).toStrictEqual({
      claim:   'notes-data',
      reclaim: 'Delete',
      modes:   ['ReadWriteOnce'],
      mounts:  [{
        container: 'notes', path: '/data', readOnly: false
      }],
      provisioner: 'rancher.io/local-path'
    });
  });

  it('reports the risks on each volume', () => {
    expect(storage().risks.map((r) => `${ r.volume } ${ r.risk }`)).toStrictEqual([
      'data deleteDestroysData', 'data rwoRollingUpdate', 'uploads deleteDestroysData', 'uploads unmounted'
    ]);
  });

  it('treats a Deployment without a strategy as RollingUpdate', () => {
    expect(storage().strategy).toBe('RollingUpdate');
  });

  it('drops the RWO risk under Recreate', () => {
    expect(storage(workload('Recreate')).risks.map((r) => r.risk)).not.toContain('rwoRollingUpdate');
  });

  it('drops the delete risk when the PV is retained', () => {
    expect(storage(workload(), 'Retain').risks.map((r) => r.risk)).not.toContain('deleteDestroysData');
  });

  it('never flags an unmounted ConfigMap volume', () => {
    expect(storage().volumes.find((v) => v.name === 'config')?.risks).toStrictEqual([]);
  });

  it('marks host-path usage as the node\'s disk', () => {
    expect(storage().volumes[0].usage).toStrictEqual({
      usedBytes: 100, capacityBytes: 1000, scope: 'node'
    });
  });

  it('flags a claim that is not bound', () => {
    const result = buildAppStorage({
      workload: workload(), claims: [claim('notes-data', '', 'Pending')], volumes: [], storageClasses: [], podStats: []
    });

    expect(result.volumes[0].risks).toContain('notBound');
  });

  it('explains each risk in a sentence', () => {
    expect(storage().risks.find((r) => r.risk === 'unmounted')?.detail).toContain('no container mounts it');
  });
});
