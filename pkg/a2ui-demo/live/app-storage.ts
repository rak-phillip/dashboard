type Json = Record<string, any>;

/**
 * "Where does this app's data live, and what's at risk?": each volume of a workload with its PVC,
 * PV and StorageClass, whether a container mounts it, and the risks Dashboard hides today (homelab
 * friction catalogue STOR-3, WKLD-3, WKLD-7, OBS-1). Built in the browser from reads made with the
 * user's own session; ConfigMap and Secret volumes are named, never read.
 */
export type StorageRisk = 'deleteDestroysData' | 'unmounted' | 'rwoRollingUpdate' | 'notBound';

export interface VolumeUsage {
  usedBytes: number;
  capacityBytes: number;
  /** `node` when the volume is a host path (local-path, hostPath), so the numbers are the node's disk. */
  scope: 'volume' | 'node';
}

export interface StorageVolume {
  name: string;
  type: 'pvc' | 'emptyDir' | 'configMap' | 'secret' | 'hostPath' | 'other';
  /** Containers that mount it, with their mount paths. */
  mounts: { container: string; path: string; readOnly: boolean }[];
  claim?: string;
  phase?: string;
  size?: string;
  accessModes?: string[];
  storageClass?: string;
  provisioner?: string;
  persistentVolume?: string;
  reclaimPolicy?: string;
  usage?: VolumeUsage;
  risks: StorageRisk[];
}

export interface AppStorage {
  kind: string;
  name: string;
  namespace: string;
  strategy?: string;
  replicas?: number;
  containers: string[];
  volumes: StorageVolume[];
  /** One line per risk, for the model to explain. */
  risks: { volume: string; risk: StorageRisk; detail: string }[];
}

const HOST_PATH_PROVISIONERS = ['rancher.io/local-path', 'microk8s.io/hostpath', 'k8s.io/minikube-hostpath'];

function typeOf(volume: Json): StorageVolume['type'] {
  if (volume.persistentVolumeClaim) {
    return 'pvc';
  }
  if (volume.emptyDir) {
    return 'emptyDir';
  }
  if (volume.configMap) {
    return 'configMap';
  }
  if (volume.secret) {
    return 'secret';
  }

  return volume.hostPath ? 'hostPath' : 'other';
}

const RISK_DETAIL: Record<StorageRisk, (v: StorageVolume, strategy?: string) => string> = {
  deleteDestroysData: (v) => `PVC ${ v.claim } is bound to a PersistentVolume with reclaim policy Delete${ v.storageClass ? ` (StorageClass ${ v.storageClass })` : '' }: deleting the PVC deletes the volume and its data`,
  unmounted:          (v) => `volume ${ v.name } is declared in the pod spec but no container mounts it, so nothing the app writes reaches it`,
  rwoRollingUpdate:   (v, strategy) => `PVC ${ v.claim } is ReadWriteOnce and the Deployment uses ${ strategy }: a new pod on another node can't attach the volume while the old pod holds it, so a rollout can stall (on a single node it attaches, so this is a risk, not a failure)`,
  notBound:           (v) => `PVC ${ v.claim } is ${ v.phase ?? 'not bound' }`,
};

export interface AppStorageInput {
  workload: Json;
  /** Every PVC in the namespace; only those the workload references are used. */
  claims: Json[];
  /** The PersistentVolumes those PVCs are bound to, as far as they could be read. */
  volumes: Json[];
  storageClasses: Json[];
  /** Kubelet summary `pods` entries for the workload's pods, for usage. */
  podStats: Json[];
}

export function buildAppStorage({
  workload, claims, volumes, storageClasses, podStats
}: AppStorageInput): AppStorage {
  const podSpec = workload.spec?.template?.spec ?? {};
  const containers: Json[] = [...(podSpec.initContainers ?? []), ...(podSpec.containers ?? [])];
  const strategy = workload.kind === 'Deployment' ? workload.spec?.strategy?.type ?? 'RollingUpdate' : workload.spec?.updateStrategy?.type;
  const stats = podStats.flatMap((p) => p.volume ?? []);

  const result: StorageVolume[] = (podSpec.volumes ?? []).map((volume: Json) => {
    const type = typeOf(volume);
    const mounts = containers.flatMap((c) => (c.volumeMounts ?? []).filter((m: Json) => m.name === volume.name).map((m: Json) => ({
      container: c.name, path: m.mountPath, readOnly: !!m.readOnly
    })));
    const entry: StorageVolume = {
      name: volume.name, type, mounts, risks: []
    };

    if (type === 'pvc') {
      const claimName = volume.persistentVolumeClaim.claimName;
      const claim = claims.find((c) => c.metadata?.name === claimName);
      const pv = volumes.find((v) => v.metadata?.name === claim?.spec?.volumeName);
      const className = claim?.spec?.storageClassName ?? pv?.spec?.storageClassName;
      const sc = storageClasses.find((s) => s.metadata?.name === className);
      const stat = stats.find((s: Json) => s.pvcRef?.name === claimName);
      const provisioner = sc?.provisioner;
      const hostPath = !!pv?.spec?.hostPath || !!pv?.spec?.local || HOST_PATH_PROVISIONERS.includes(provisioner);

      Object.assign(entry, {
        claim:            claimName,
        phase:            claim?.status?.phase,
        size:             claim?.status?.capacity?.storage ?? claim?.spec?.resources?.requests?.storage,
        accessModes:      claim?.spec?.accessModes,
        storageClass:     className,
        provisioner,
        persistentVolume: pv?.metadata?.name,
        reclaimPolicy:    pv?.spec?.persistentVolumeReclaimPolicy ?? sc?.reclaimPolicy,
        usage:            stat?.usedBytes !== undefined ? {
          usedBytes: stat.usedBytes, capacityBytes: stat.capacityBytes, scope: hostPath ? 'node' : 'volume'
        } : undefined,
      });
      if (entry.reclaimPolicy === 'Delete') {
        entry.risks.push('deleteDestroysData');
      }
      if (entry.phase && entry.phase !== 'Bound') {
        entry.risks.push('notBound');
      }
      if (mounts.length && strategy === 'RollingUpdate' && workload.kind === 'Deployment' && (entry.accessModes ?? []).some((m) => m === 'ReadWriteOnce' || m === 'ReadWriteOncePod')) {
        entry.risks.push('rwoRollingUpdate');
      }
    }
    // An unmounted ConfigMap or Secret volume is harmless; unmounted storage loses data.
    if (!mounts.length && (type === 'pvc' || type === 'emptyDir' || type === 'hostPath')) {
      entry.risks.push('unmounted');
    }

    return entry;
  });

  return {
    kind:       workload.kind,
    name:       workload.metadata?.name,
    namespace:  workload.metadata?.namespace,
    strategy,
    replicas:   workload.spec?.replicas,
    containers: (podSpec.containers ?? []).map((c: Json) => c.name),
    volumes:    result,
    risks:      result.flatMap((v) => v.risks.map((risk) => ({
      volume: v.name, risk, detail: RISK_DETAIL[risk](v, strategy)
    }))),
  };
}
