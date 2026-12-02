import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import type { ClusterGet, ClusterNodeStats } from '../live/cluster-tools';
import type { VolumeReading, VolumeResolver } from '../rancher-catalog/live-volume';

type Json = Record<string, any>;

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

/**
 * A PVC's usage from the kubelet summary of the node running a pod that mounts it. A host-path
 * volume (local-path, hostPath) reports the node filesystem's own figures, which is how it's told
 * apart without reading the PV.
 */
export function readVolume(summary: Json, namespace: string, claim: string): VolumeReading | undefined {
  const stat = (summary.pods ?? [])
    .filter((p: Json) => p.podRef?.namespace === namespace)
    .flatMap((p: Json) => p.volume ?? [])
    .find((v: Json) => v.pvcRef?.name === claim && v.usedBytes !== undefined);

  if (!stat) {
    return undefined;
  }

  const fs = summary.node?.fs ?? {};

  return {
    usedBytes: stat.usedBytes, capacityBytes: stat.capacityBytes, scope: stat.capacityBytes === fs.capacityBytes && stat.usedBytes === fs.usedBytes ? 'node' : 'volume'
  };
}

/** Reads a PVC's usage every interval while a VolumeUsage is mounted. */
export function createVolumeResolver(get: ClusterGet, nodeStats: ClusterNodeStats, intervalMs = 30_000): VolumeResolver {
  return ({ namespace, claim }) => {
    const reading = shallowRef<VolumeReading>();
    const error = ref<string>();

    if (!NAME.test(namespace) || !NAME.test(claim)) {
      error.value = 'namespace and claim must be valid names';

      return { reading, error };
    }

    async function load() {
      try {
        const pods: Json[] = (await get('pod', namespace)).data ?? [];
        const pod = pods.find((p) => p.status?.phase === 'Running' && (p.spec?.volumes ?? []).some((v: Json) => v.persistentVolumeClaim?.claimName === claim));

        if (!pod?.spec?.nodeName) {
          reading.value = undefined;
          error.value = 'notMounted';

          return;
        }
        reading.value = readVolume(await nodeStats(pod.spec.nodeName), namespace, claim);
        error.value = reading.value ? undefined : 'notMounted';
      } catch (e) {
        error.value = (e as { message?: string })?.message ?? String(e);
      }
    }

    load();
    const timer = setInterval(load, intervalMs);

    if (getCurrentScope()) {
      onScopeDispose(() => clearInterval(timer));
    }

    return { reading, error };
  };
}
