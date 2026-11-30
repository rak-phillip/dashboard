import type { A2uiSession, A2uiSessionError } from '../a2ui-vue';

/**
 * Applies one render_ui batch. A batch is not atomic in web_core: a
 * createSurface can succeed before a later message in the same batch fails,
 * and the model's corrected retry then fails with "Surface … already exists".
 * Here a createSurface always starts the surface from scratch, so retries and
 * full redraws both work.
 */
export function applyRenderBatch(session: A2uiSession, messages: unknown[]): A2uiSessionError[] {
  const recreated = messages
    .map((message) => (message as { createSurface?: { surfaceId?: unknown } })?.createSurface?.surfaceId)
    .filter((surfaceId): surfaceId is string => typeof surfaceId === 'string' && !!session.processor.getSurface(surfaceId));

  if (recreated.length) {
    session.process(recreated.map((surfaceId) => ({ version: '1.0', deleteSurface: { surfaceId } })));
  }

  return session.process(messages);
}
