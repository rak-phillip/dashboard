import { effectScope } from 'vue';
import { useLiveDiagnosis, type LiveEvent, type StepResponse } from '../use-live-diagnosis';

const usage = {
  input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0
};
const step = (content: StepResponse['content'], stopReason = 'tool_use', stopDetails: StepResponse['stop_details'] = null): StepResponse => ({
  model: 'claude-opus-5-5', stop_reason: stopReason, stop_details: stopDetails, content, usage
});
const toolUse = (id: string, name: string, input: unknown) => ({
  type: 'tool_use', id, name, input
});

function setup(responses: Array<StepResponse | { status: number; body: unknown } | Error>, render: (m: unknown[]) => unknown[] = () => []) {
  const requests: any[] = [];
  const fetchImpl = jest.fn(async(_url: string, init: Parameters<typeof fetch>[1]) => {
    requests.push(JSON.parse(String(init?.body)));
    const next = responses.shift();

    if (next instanceof Error) {
      throw next;
    }
    if (next && 'status' in next) {
      return {
        ok: false, status: next.status, json: async() => next.body
      } as Response;
    }

    return {
      ok: true, status: 200, json: async() => next
    } as Response;
  });
  const runTool = jest.fn(async(name: string) => ({ ok: true as const, data: { from: name } }));
  const events: LiveEvent[] = [];
  const scope = effectScope();
  const live = scope.run(() => useLiveDiagnosis({
    relayUrl:     'http://relay/diagnose/step',
    namespace:    () => 'a2ui-demo',
    capabilities: { '1.0': { supportedCatalogIds: ['basic'] } },
    runTool,
    render,
    onEvent:      (e) => events.push(e),
    maxSteps:     4,
    fetchImpl:    fetchImpl as unknown as typeof fetch,
  }))!;

  return {
    live, requests, runTool, events, scope
  };
}

describe('useLiveDiagnosis', () => {
  it('runs tools in the browser and sends every result back in one user message', async() => {
    const { live, requests, runTool } = setup([
      step([toolUse('t1', 'get_workload', { kind: 'Deployment', name: 'checkout' }), toolUse('t2', 'list_events', { objectNamePrefix: 'checkout' })]),
      step([{ type: 'text', text: 'Done.' }], 'end_turn'),
    ]);

    await live.ask('Why?');

    expect({
      state:   live.state.value,
      tools:   runTool.mock.calls.map(([name]) => name),
      results: requests[1].messages[2].content.map((b: any) => [b.type, b.tool_use_id, b.is_error]),
    }).toStrictEqual({
      state: 'done', tools: ['get_workload', 'list_events'], results: [['tool_result', 't1', false], ['tool_result', 't2', false]]
    });
  });

  it('keeps the conversation append-only, assistant turns unchanged', async() => {
    const thinking = {
      type: 'thinking', thinking: '', signature: 'sig'
    };
    const { live, requests } = setup([
      step([thinking, toolUse('t1', 'list_pods', { labelSelector: 'app=x' })]),
      step([{ type: 'text', text: 'ok' }], 'end_turn'),
    ]);

    await live.ask('Why?');

    expect(requests[1].messages.slice(0, 2)).toStrictEqual([
      { role: 'user', content: 'Why?' },
      { role: 'assistant', content: [thinking, toolUse('t1', 'list_pods', { labelSelector: 'app=x' })] },
    ]);
  });

  it('sends the namespace and capabilities with every step', async() => {
    const { live, requests } = setup([step([{ type: 'text', text: 'ok' }], 'end_turn')]);

    await live.ask('Why?');

    expect({ namespace: requests[0].namespace, capabilities: requests[0].capabilities }).toStrictEqual({ namespace: 'a2ui-demo', capabilities: { '1.0': { supportedCatalogIds: ['basic'] } } });
  });

  it('returns renderer errors to the model as a failed tool result', async() => {
    const render = jest.fn().mockReturnValueOnce([{ code: 'VALIDATION_FAILED', message: 'bad' }]).mockReturnValueOnce([]);
    const { live, requests } = setup([
      step([toolUse('r1', 'render_ui', { messages: [{ version: '1.0' }] })]),
      step([toolUse('r2', 'render_ui', { messages: [{ version: '1.0' }] })]),
      step([{ type: 'text', text: 'ok' }], 'end_turn'),
    ], render);

    await live.ask('Why?');

    expect({
      first:  [requests[1].messages[2].content[0].is_error, requests[1].messages[2].content[0].content.includes('VALIDATION_FAILED')],
      second: requests[2].messages[4].content[0].is_error,
      state:  live.state.value,
    }).toStrictEqual({
      first: [true, true], second: false, state: 'done'
    });
  });

  it('rejects render_ui input without a messages array', async() => {
    const render = jest.fn();
    const { live, requests } = setup([
      step([toolUse('r1', 'render_ui', { surface: {} })]),
      step([{ type: 'text', text: 'ok' }], 'end_turn'),
    ], render);

    await live.ask('Why?');

    expect({ rendered: render.mock.calls.length, isError: requests[1].messages[2].content[0].is_error }).toStrictEqual({ rendered: 0, isError: true });
  });

  it.each([
    ['a refusal', [step([], 'refusal', { category: 'cyber', explanation: 'Declined.' })], { kind: 'refusal', message: 'Declined.' }],
    ['running out of tokens', [step([], 'max_tokens')], { kind: 'limit', message: 'The model ran out of output tokens before finishing.' }],
    ['a model error from the relay', [{ status: 502, body: { error: { kind: 'model', message: 'overloaded' } } }], { kind: 'model', message: 'overloaded' }],
    ['a rejected request', [{ status: 400, body: { error: { kind: 'request', message: 'namespace is not a valid Kubernetes name' } } }], { kind: 'request', message: 'namespace is not a valid Kubernetes name' }],
  ])('fails visibly on %s', async(_label, responses, failure) => {
    const { live } = setup(responses as any);

    await live.ask('Why?');

    expect({ state: live.state.value, failure: live.failure.value }).toStrictEqual({ state: 'failed', failure });
  });

  it('explains an unreachable relay', async() => {
    const { live } = setup([new TypeError('Failed to fetch')]);

    await live.ask('Why?');

    expect(live.failure.value).toStrictEqual({ kind: 'network', message: `Could not reach the relay at http://relay/diagnose/step (Failed to fetch). Check that it is running and that its allowed origins include this page (${ window.location.origin }).` });
  });

  it('stops after the step limit', async() => {
    const loop = () => step([toolUse('t', 'list_pods', { labelSelector: 'app=x' })]);
    const { live, requests } = setup([loop(), loop(), loop(), loop(), loop()]);

    await live.ask('Why?');

    expect({ steps: requests.length, failure: live.failure.value }).toStrictEqual({ steps: 4, failure: { kind: 'limit', message: 'Stopped after 4 model steps without a final answer.' } });
  });

  it('preserves conversationId and message history across sendAction and follow-up turns', async() => {
    const { live, requests } = setup([
      step([{ type: 'text', text: 'Overview rendered.' }], 'end_turn'),
      step([{ type: 'text', text: 'Investigating checkout.' }], 'end_turn'),
    ]);

    await live.ask("What's unhealthy?");
    await live.sendAction({ name: 'investigate_workload', context: { kind: 'Deployment', name: 'checkout' } });

    expect({
      sameConversation: requests[0].conversationId === requests[1].conversationId,
      turnCount:        live.turnCount.value,
      secondTurnRoles:  requests[1].messages.map((m: any) => m.role),
      actionMentioned:  String(requests[1].messages[2].content).includes('investigate_workload'),
    }).toStrictEqual({
      sameConversation: true,
      turnCount:        2,
      secondTurnRoles:  ['user', 'assistant', 'user'],
      actionMentioned:  true,
    });
  });

  it('pops the unsent user message on network failure so the next turn still alternates roles', async() => {
    const { live, requests } = setup([
      new TypeError('Failed to fetch'),
      step([{ type: 'text', text: 'Recovered.' }], 'end_turn'),
    ]);

    await live.ask('First try');
    await live.ask('Retry');

    expect({
      state: live.state.value,
      roles: requests[1].messages.map((m: any) => m.role),
      text:  requests[1].messages[0].content,
    }).toStrictEqual({
      state: 'done',
      roles: ['user'],
      text:  'Retry',
    });
  });
});
