import { onScopeDispose, readonly, ref } from 'vue';
import type { ToolResult } from './cluster-tools';

/**
 * Minimal shapes of the Messages API content the browser handles. The SDK
 * lives only in the relay, so the extension doesn't depend on it.
 */
export interface ContentBlock {
  type: string;
  [key: string]: unknown;
}
export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}
export interface StepResponse {
  model: string;
  stop_reason: string | null;
  stop_details: { category?: string | null; explanation?: string | null } | null;
  content: ContentBlock[];
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
}

export type LiveState = 'idle' | 'thinking' | 'tools' | 'done' | 'failed';

/** Where a failure came from; model, relay and cluster failures are never shown as rendering errors. */
export interface LiveFailure {
  kind: 'model' | 'relay' | 'request' | 'refusal' | 'limit' | 'network';
  message: string;
}

export type LiveEvent =
  | { type: 'step'; step: number; response: StepResponse }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; input: unknown; result: ToolResult | { ok: boolean; rendered?: number; errors?: unknown[] } }
  | { type: 'failure'; failure: LiveFailure };

export interface LiveDiagnosisOptions {
  relayUrl: string;
  /** The namespace every tool is fixed to, read when a question is asked. */
  namespace: () => string;
  /** What the client renders, from `MessageProcessor.getClientCapabilities`. */
  capabilities: unknown;
  /** Resource kinds and write actions extensions registered (host/extensions.ts `describeForModel`). */
  extensions?: () => unknown;
  /** Authoring mode: where a composed view will render (see pages/ComposePage.vue); omitted for troubleshooting. */
  compose?: () => unknown;
  /** Runs one read-only cluster tool. */
  runTool: (name: string, input: unknown) => Promise<ToolResult>;
  /** Applies A2UI messages; returns protocol errors. */
  render: (messages: unknown[]) => unknown[];
  onEvent?: (event: LiveEvent) => void;
  maxSteps?: number;
  fetchImpl?: typeof fetch;
}

const newConversationId = () => `conv-${ Math.random().toString(36).slice(2, 12) }${ Date.now().toString(36) }`;

/**
 * Runs the model loop: the relay returns one model step at a time, the browser
 * executes the requested tools with the user's session and sends the results
 * back. The conversation is append-only, so thinking blocks stay valid.
 */
export function useLiveDiagnosis(options: LiveDiagnosisOptions) {
  const fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
  const maxSteps = options.maxSteps ?? 8;
  const state = ref<LiveState>('idle');
  const failure = ref<LiveFailure>();
  const turnCount = ref(0);
  let conversationId: string | undefined;
  const messages: ConversationMessage[] = [];
  let cancelled = false;

  const emit = (event: LiveEvent) => options.onEvent?.(event);
  const fail = (f: LiveFailure) => {
    failure.value = f;
    state.value = 'failed';
    emit({ type: 'failure', failure: f });
  };

  async function runTool(block: ContentBlock): Promise<ContentBlock> {
    const name = String(block.name);
    const input = block.input as Record<string, unknown> | undefined;

    if (name === 'render_ui') {
      const messages = Array.isArray(input?.messages) ? input.messages : undefined;
      const errors = messages ? options.render(messages) : [{ message: 'input.messages must be an array of A2UI messages' }];
      const ok = errors.length === 0;

      emit({
        type:   'tool',
        name,
        input,
        result: {
          ok, rendered: messages?.length ?? 0, errors
        }
      });

      return {
        type:        'tool_result',
        tool_use_id: block.id,
        is_error:    !ok,
        content:     ok ? `Rendered ${ messages?.length } message(s).` : `The renderer rejected these messages:\n${ JSON.stringify(errors, null, 2) }`,
      };
    }

    const result = await options.runTool(name, input);

    emit({
      type: 'tool', name, input, result
    });

    return {
      type:        'tool_result',
      tool_use_id: block.id,
      is_error:    !result.ok,
      content:     result.ok ? JSON.stringify(result.data) : result.error,
    };
  }

  async function runTurn(userMessage: string) {
    if (state.value === 'thinking' || state.value === 'tools') {
      return;
    }

    cancelled = false;
    failure.value = undefined;
    conversationId ??= newConversationId();
    const namespace = options.namespace();

    turnCount.value++;
    messages.push({ role: 'user', content: userMessage });
    const startLength = messages.length - 1;

    for (let step = 1; step <= maxSteps; step++) {
      state.value = 'thinking';
      let response: Response;

      try {
        response = await fetchImpl(options.relayUrl, {
          method:  'POST',
          headers: { 'content-type': 'application/json' },
          body:    JSON.stringify({
            conversationId, namespace, capabilities: options.capabilities, extensions: options.extensions?.(), compose: options.compose?.(), messages
          }),
        });
      } catch (e) {
        if (messages.length === startLength + 1) {
          messages.pop();
        }

        return fail({ kind: 'network', message: `Could not reach the relay at ${ options.relayUrl } (${ e instanceof Error ? e.message : String(e) }). Check that it is running and that its allowed origins include this page (${ globalThis.location?.origin ?? 'unknown' }).` });
      }

      if (cancelled) {
        return;
      }

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (messages.length === startLength + 1) {
          messages.pop();
        }

        return fail({ kind: body?.error?.kind ?? 'relay', message: body?.error?.message ?? `HTTP ${ response.status }` });
      }

      const data = body as StepResponse;

      // Append the assistant turn unchanged: thinking and tool_use blocks included.
      messages.push({ role: 'assistant', content: data.content });
      emit({
        type: 'step', step, response: data
      });

      for (const block of data.content) {
        if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
          emit({ type: 'text', text: block.text.trim() });
        }
      }

      if (data.stop_reason === 'refusal') {
        return fail({ kind: 'refusal', message: data.stop_details?.explanation ?? `The model declined (${ data.stop_details?.category ?? 'no category' }).` });
      }
      if (data.stop_reason === 'max_tokens') {
        return fail({ kind: 'limit', message: 'The model ran out of output tokens before finishing.' });
      }

      const toolUses = data.content.filter((block) => block.type === 'tool_use');

      if (toolUses.length === 0) {
        state.value = 'done';

        return;
      }

      state.value = 'tools';
      const results = await Promise.all(toolUses.map(runTool));

      if (cancelled) {
        return;
      }
      // All results for one assistant turn go back in a single user message.
      messages.push({ role: 'user', content: results });
    }

    fail({ kind: 'limit', message: `Stopped after ${ maxSteps } model steps without a final answer.` });
  }

  function ask(question: string) {
    return runTurn(question);
  }

  function sendAction(action: { name: string; context?: Record<string, unknown> }, preamble?: string) {
    const prompt = `The user triggered UI action "${ action.name }" with context: ${ JSON.stringify(action.context ?? {}) }. Investigate if needed and update the surface.`;

    return runTurn(preamble ? `${ preamble } ${ prompt }` : prompt);
  }

  onScopeDispose(() => {
    cancelled = true;
  });

  return {
    state: readonly(state), failure: readonly(failure), turnCount: readonly(turnCount), ask, sendAction
  };
}
