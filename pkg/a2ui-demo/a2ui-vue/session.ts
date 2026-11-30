import { onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import { MessageProcessor } from '@a2ui/web_core/processing';
import type { ActionPayload, SurfaceModel } from '@a2ui/web_core/state';
import type { ComponentApi } from '@a2ui/web_core/catalog';
import type { VueCatalog } from './catalog';

/** A protocol or rendering failure, normalized from the core's error channels. */
export interface A2uiSessionError {
  code: string;
  message: string;
  surfaceId?: string;
  path?: string;
}

export interface A2uiSessionOptions {
  catalogs: readonly VueCatalog[];
  /** Called for every action a rendered component dispatches. */
  onAction?: (action: ActionPayload) => void;
}

export interface A2uiSession {
  readonly catalogs: readonly VueCatalog[];
  readonly processor: MessageProcessor<ComponentApi>;
  /** Live surfaces in creation order. */
  readonly surfaces: Readonly<ShallowRef<readonly SurfaceModel<ComponentApi>[]>>;
  readonly errors: Readonly<ShallowRef<readonly A2uiSessionError[]>>;
  /** Applies agent messages; invalid messages are reported in `errors` and returned. */
  process(messages: unknown): A2uiSessionError[];
}

/**
 * Connects an A2UI message processor to Vue state for the lifetime of the
 * current effect scope. Render each of `surfaces` with `A2uiSurface`.
 */
export function useA2uiSession(options: A2uiSessionOptions): A2uiSession {
  const processor = new MessageProcessor<ComponentApi>(
    options.catalogs.map(({ catalog }) => catalog),
    (action) => options.onAction?.(action)
  );
  const surfaces = shallowRef<readonly SurfaceModel<ComponentApi>[]>([]);
  const errors = shallowRef<readonly A2uiSessionError[]>([]);

  const syncSurfaces = () => {
    surfaces.value = [...processor.getSurfaces().values()];
  };
  const report = (found: A2uiSessionError[]) => {
    if (found.length) {
      errors.value = [...errors.value, ...found];
    }
  };

  const subscriptions = [
    processor.onSurfaceCreated(syncSurfaces),
    processor.onSurfaceDeleted(syncSurfaces),
    processor.model.onError.subscribe(({
      code, message, surfaceId, path
    }) => report([{
      code, message, surfaceId, path: path as string | undefined
    }])),
  ];

  onScopeDispose(() => {
    subscriptions.forEach((subscription) => subscription.unsubscribe());
    processor.dispose();
  });

  return {
    catalogs: options.catalogs,
    processor,
    surfaces,
    errors,
    process(messages) {
      const found = processor.processMessagesWithErrors(messages).map(({ error }) => ({
        code: error.code, message: error.message, surfaceId: error.surfaceId, path: error.path
      }));

      report(found);

      return found;
    },
  };
}
