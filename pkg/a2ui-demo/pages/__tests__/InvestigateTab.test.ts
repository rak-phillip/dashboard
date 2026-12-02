import { LabeledInput } from '@components/Form/LabeledInput';
import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import InvestigateTab from '../InvestigateTab.vue';

const mockStore = {
  getters: {
    'cluster/urlFor':    (type: string) => `/v1/${ type }`,
    'cluster/schemaFor': () => undefined,
    'cluster/byId':      () => undefined,
    clusterId:           'local',
  } as Record<string, unknown>,
  dispatch: jest.fn(),
};

jest.mock('vuex', () => ({ useStore: () => mockStore }));

const relay = jest.fn();

function mountTab(type = 'apps.deployment') {
  return shallowMount(InvestigateTab, { props: { resource: { type, metadata: { name: 'checkout', namespace: 'a2ui-demo' } } } });
}

const diagnoseButton = (wrapper: ReturnType<typeof mountTab>) => wrapper.findAllComponents(RcButton).find((b) => b.attributes('data-testid') === 'a2ui-investigate-diagnose');

describe('investigateTab', () => {
  beforeEach(() => {
    relay.mockReset();
    // The relay answers with a final step and no tool calls.
    relay.mockResolvedValue({
      ok:   true,
      json: () => Promise.resolve({
        content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }
      }),
    });
    globalThis.fetch = relay as unknown as typeof fetch;
  });

  it('calls no model when the tab opens', () => {
    mountTab();

    expect(relay.mock.calls).toStrictEqual([]);
  });

  it('offers a question field before anything is asked', () => {
    const wrapper = mountTab();

    expect(wrapper.find('[data-testid="a2ui-investigate-ask"]').exists()).toBe(true);
  });

  it('labels the field as a question about the resource before the first answer', () => {
    const wrapper = mountTab();

    expect(wrapper.findComponent(LabeledInput).attributes('label')).toBe('%a2uiDemo.investigate.ask%');
  });

  it.each([
    ['apps.deployment', 'Deployment'],
    ['apps.statefulset', 'StatefulSet'],
    ['apps.daemonset', 'DaemonSet'],
  ])('asks about this %p and its namespace on Diagnose', async(type, kind) => {
    const wrapper = mountTab(type);

    diagnoseButton(wrapper)?.vm.$emit('click');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const body = JSON.parse(relay.mock.calls[0][1].body);
    const first = body.messages[0];
    const text = typeof first.content === 'string' ? first.content : first.content.map((b: { text?: string }) => b.text ?? '').join('');

    // jest.setup's t() returns the key followed by its parameters.
    expect({ namespace: body.namespace, text }).toStrictEqual({
      namespace: 'a2ui-demo',
      text:      `a2uiDemo.investigate.prompt-${ JSON.stringify({
        kind, name: 'checkout', namespace: 'a2ui-demo'
      }) }`,
    });
  });
});
