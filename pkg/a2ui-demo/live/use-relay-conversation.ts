import { computed, ref, shallowRef, type Ref } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { useA2uiSession } from '../a2ui-vue';
import { createClusterClient, type DashboardA2uiHost } from '../host';
import { applyViewContext, type ViewContext } from '../host/view-context';
import { createClusterTools } from './cluster-tools';
import { useLiveDiagnosis, type LiveEvent } from './use-live-diagnosis';
import { applyRenderBatch } from './render-batch';
import { describeForModel } from '../host/extensions';

export const RELAY_URL = '/a2ui-relay/diagnose/step';

export interface RelayConversationOptions {
  host: DashboardA2uiHost;
  /** The namespace the read-only tools are fixed to. */
  namespace: () => string;
  onEvent?: (event: LiveEvent) => void;
  /** What the page is about, written into each surface at /context so templates can bind to it. */
  context?: () => ViewContext | undefined;
  /** Authoring mode: the location a composed view is for. */
  compose?: () => unknown;
}

/**
 * One conversation with the demo relay rendered through a shared host: the read-only tools run
 * in the browser with the user's session, write-gate buttons go to the host, every other button
 * goes back to the model, and the messages behind the current surface are kept for Save view.
 */
export function useRelayConversation(options: RelayConversationOptions) {
  const store = useStore();
  const { t } = useI18n(store);
  const client = createClusterClient(store);
  const tools = computed(() => createClusterTools(client.get, options.namespace(), client.logs, client.nodeStats));

  // Everything rendered without errors since the last createSurface, which redraws from scratch.
  const surfaceMessages = shallowRef<unknown[]>([]);
  // The last question asked; a saved view keeps it for Regenerate.
  const askedPrompt: Ref<string | undefined> = ref();
  const activeAction = ref<string>();

  function render(messages: unknown[]) {
    const errors = applyRenderBatch(session, messages);

    applyViewContext(session, options.context?.());

    if (!errors.length) {
      const redraws = messages.some((m) => !!(m as { createSurface?: unknown })?.createSurface);

      surfaceMessages.value = redraws ? [...messages] : [...surfaceMessages.value, ...messages];
    }

    return errors;
  }

  const session = useA2uiSession({
    catalogs: options.host.catalogs,
    onAction(action) {
      if (options.host.onAction(action)) {
        return;
      }

      const ctx = (action.context ?? {}) as Record<string, unknown>;
      const target = typeof ctx.name === 'string' && ctx.name ? ctx.name : undefined;

      activeAction.value = target ? t('a2uiDemo.live.investigatingTarget', { name: target }, true) : t('a2uiDemo.live.runningAction', { action: action.name }, true);
      options.host.rollout.stop();
      options.host.child.close();
      live.sendAction({ name: action.name, context: ctx }).finally(() => {
        activeAction.value = undefined;
      });
    },
  });

  const live = useLiveDiagnosis({
    extensions:   describeForModel,
    compose:      options.compose,
    relayUrl:     RELAY_URL,
    namespace:    options.namespace,
    capabilities: session.processor.getClientCapabilities({ version: '1.0', includeInlineCatalogs: true }),
    runTool:      (name, input) => tools.value.run(name, input),
    render,
    onEvent:      options.onEvent,
  });

  const busy = computed(() => live.state.value === 'thinking' || live.state.value === 'tools');

  /** What the model is doing, for a busy indicator; empty when idle. */
  const status = computed(() => {
    const doing = live.state.value === 'thinking' ? t('a2uiDemo.live.thinking') : live.state.value === 'tools' ? t('a2uiDemo.live.tools') : '';

    return doing && activeAction.value ? `${ activeAction.value } (${ doing })` : doing;
  });

  function ask(prompt: string) {
    askedPrompt.value = prompt;
    options.host.rollout.stop();
    options.host.child.close();

    return live.ask(prompt);
  }

  return {
    session, live, busy, status, ask, surfaceMessages, askedPrompt
  };
}
