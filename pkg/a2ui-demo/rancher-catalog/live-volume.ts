import { inject, provide, type InjectionKey, type Ref } from 'vue';

export interface VolumeQuery {
  namespace: string;
  /** The PersistentVolumeClaim to measure. */
  claim: string;
}

export interface VolumeReading {
  usedBytes: number;
  capacityBytes: number;
  /** `node` when the volume is a host path, so the numbers are the whole node disk. */
  scope: 'volume' | 'node';
}

export interface LiveVolume {
  reading: Readonly<Ref<VolumeReading | undefined>>;
  /** Why there's no reading: not mounted by a running pod, or no permission to read the kubelet. */
  error: Readonly<Ref<string | undefined>>;
}

/**
 * Called once in a VolumeUsage's setup; the host reads the kubelet summary with the user's session
 * and stops when the component unmounts. The model never supplies the numbers.
 */
export type VolumeResolver = (query: VolumeQuery) => LiveVolume;

export const VOLUME_KEY: InjectionKey<VolumeResolver> = Symbol('a2ui-volume');

export function provideVolume(resolver: VolumeResolver) {
  provide(VOLUME_KEY, resolver);
}

export function useVolume(): VolumeResolver | undefined {
  return inject(VOLUME_KEY, undefined);
}
