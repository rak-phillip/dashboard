import { nextTick, ref, shallowRef } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import { LabeledInput } from '@components/Form/LabeledInput';
import ComposeRun from '../ComposeRun.vue';
import TemplatePreview from '../TemplatePreview.vue';
import ComponentInspector from '../ComponentInspector.vue';

const deployments = [
  {
    id: 'a2ui-demo/navidrome', type: 'apps.deployment', metadata: { name: 'navidrome', namespace: 'a2ui-demo' }, spec: { selector: { matchLabels: { app: 'navidrome' } } }
  },
  {
    id: 'a2ui-demo/orders', type: 'apps.deployment', metadata: { name: 'orders', namespace: 'a2ui-demo' }, spec: { selector: { matchLabels: { app: 'orders' } } }
  },
];

const mockSurface = shallowRef<unknown[]>([]);
const mockAsk = jest.fn();
const mockSaveDraft = jest.fn((input: Record<string, unknown>) => ({ ...input, draft: true }));
const mockSave = jest.fn();
let mockCompose: (() => unknown) | undefined;

const mockQuery: Record<string, string> = {};

jest.mock('vue-router', () => ({ useRoute: () => ({ query: mockQuery, params: { cluster: 'local' } }) }));
jest.mock('../../live/use-relay-conversation', () => ({
  useRelayConversation: (options: { compose?: () => unknown }) => {
    mockCompose = options.compose;

    return {
      live: { turnCount: ref(0), failure: ref() }, busy: ref(false), status: ref(''), ask: mockAsk, surfaceMessages: mockSurface
    };
  },
}));
jest.mock('../../host', () => ({
  A2uiHostDialogs:      { template: '<div />' },
  DEMO_INGRESS_DOMAIN:  'example',
  createClusterClient:  () => ({ get: () => Promise.resolve({ data: deployments }) }),
  useDashboardA2uiHost: () => ({ catalogs: [], views: { saveDraft: mockSaveDraft, save: mockSave } }),
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// A template that binds to /context, and one that still names the sample.
const bound = [{
  version:          '1.0',
  updateComponents: {
    surfaceId:  's',
    components: [{
      id: 'root', component: 'Section', title: 'Health', children: []
    }, {
      id: 'sum', component: 'ResourceSummary', name: { '@path': '/context/name' }
    }]
  }
}];
const literal = [{
  version:          '1.0',
  updateComponents: {
    surfaceId:  's',
    components: [{
      id: 'root', component: 'Section', title: 'navidrome health', children: []
    }]
  }
}];

async function mountRun() {
  const wrapper = shallowMount(ComposeRun);

  await flush();
  await nextTick();

  return wrapper;
}

const button = (wrapper: Awaited<ReturnType<typeof mountRun>>, id: string) => wrapper.findAllComponents(RcButton).find((b) => b.attributes('data-testid') === id);

describe('composeRun', () => {
  beforeEach(() => {
    delete mockQuery.location;
    mockSurface.value = [];
    mockAsk.mockReset();
    mockSaveDraft.mockClear();
    mockSave.mockReset();
  });

  it('tells the relay it is authoring for a tab on every Deployment', async() => {
    await mountRun();

    expect(mockCompose?.()).toStrictEqual({ location: 'workloadTab', kind: 'Deployment' });
  });

  it('sends the description to the model', async() => {
    const wrapper = await mountRun();

    wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-compose-describe')?.vm.$emit('update:value', 'A health view');
    await nextTick();
    await wrapper.find('form').trigger('submit');

    expect(mockAsk).toHaveBeenCalledWith('A health view');
  });

  it('previews the draft on the chosen sample', async() => {
    const wrapper = await mountRun();

    mockSurface.value = bound;
    await nextTick();

    expect(wrapper.findComponent(TemplatePreview).props('context')).toMatchObject({
      name: 'navidrome', namespace: 'a2ui-demo', podSelector: 'app=navidrome'
    });
  });

  it('offers saving only once the draft passes the template check', async() => {
    const wrapper = await mountRun();

    mockSurface.value = literal;
    await nextTick();

    expect(button(wrapper, 'a2ui-compose-save-draft')?.attributes('disabled')).toBe('true');
  });

  it('saves a draft placed as a template for every Deployment', async() => {
    const wrapper = await mountRun();

    mockSurface.value = bound;
    await nextTick();
    await button(wrapper, 'a2ui-compose-save-draft')?.trigger('click');

    expect(mockSaveDraft).toHaveBeenCalledWith({
      namespace: 'a2ui-demo', title: 'Health', source: 'Compose', messages: bound, pins: { template: { type: 'apps.deployment' } }
    });
  });

  it('starts from the location a card asked for', async() => {
    mockQuery.location = 'workloadCard:StatefulSet';
    await mountRun();

    expect(mockCompose?.()).toStrictEqual({ location: 'workloadCard', kind: 'StatefulSet' });
  });

  it('saves a card view placed on every workload of its kind', async() => {
    mockQuery.location = 'workloadCard:Deployment';
    const wrapper = await mountRun();

    mockSurface.value = bound;
    await nextTick();
    await button(wrapper, 'a2ui-compose-save-draft')?.trigger('click');

    expect(mockSaveDraft.mock.calls[0]?.[0]?.pins).toStrictEqual({ card: { type: 'apps.deployment' } });
  });

  it('saves a panel above the Workloads list without a sample or template check', async() => {
    mockQuery.location = 'workloadsPanel:Workload';
    const wrapper = await mountRun();

    mockSurface.value = literal;
    await nextTick();
    await button(wrapper, 'a2ui-compose-save-draft')?.trigger('click');

    expect({ compose: mockCompose?.(), pins: mockSaveDraft.mock.calls[0]?.[0]?.pins }).toStrictEqual({ compose: { location: 'workloadsPanel', kind: 'Workload' }, pins: { panel: { list: 'workload' } } });
  });

  it('frames a workload card preview inside a card container', async() => {
    mockQuery.location = 'workloadCard:Deployment';
    const wrapper = await mountRun();

    mockSurface.value = bound;
    await nextTick();

    expect(wrapper.find('[data-testid="a2ui-compose-card-frame"]').exists()).toBe(true);
  });

  it('saves a Cluster Dashboard view without a sample or template check', async() => {
    mockQuery.location = 'clusterDashboard:Cluster';
    const wrapper = await mountRun();

    mockSurface.value = literal;
    await nextTick();
    await button(wrapper, 'a2ui-compose-save-draft')?.trigger('click');

    expect({ compose: mockCompose?.(), pins: mockSaveDraft.mock.calls[0]?.[0]?.pins }).toStrictEqual({ compose: { location: 'clusterDashboard', kind: 'Cluster' }, pins: { clusterDashboard: true } });
  });

  it('applies inspector edits to the preview and undo restores the prior snapshot', async() => {
    const wrapper = await mountRun();

    mockSurface.value = bound;
    await nextTick();

    const edited = [{
      version:          '1.0',
      updateComponents: {
        surfaceId:  's',
        components: [{
          id: 'root', component: 'Section', title: 'Renamed Health', children: []
        }, {
          id: 'sum', component: 'ResourceSummary', name: { '@path': '/context/name' }
        }]
      }
    }];

    wrapper.findComponent(ComponentInspector).vm.$emit('update', edited);
    await nextTick();
    const afterEdit = (wrapper.findComponent(TemplatePreview).props('messages') as any[])?.[0]?.updateComponents?.components?.[0]?.title;

    wrapper.findComponent(ComponentInspector).vm.$emit('undo');
    await nextTick();
    const afterUndo = (wrapper.findComponent(TemplatePreview).props('messages') as any[])?.[0]?.updateComponents?.components?.[0]?.title;

    expect({ afterEdit, afterUndo }).toStrictEqual({ afterEdit: 'Renamed Health', afterUndo: 'Health' });
  });
});

