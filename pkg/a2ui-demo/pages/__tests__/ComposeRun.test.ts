import { nextTick, ref, shallowRef } from 'vue';
import { config, shallowMount } from '@vue/test-utils';
import MarkdownBlocks from '../../a2ui-vue/basic/MarkdownBlocks.vue';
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
const mockGetDraft = jest.fn();
const mockUpdateDraft = jest.fn((id: string, input: Record<string, unknown>) => ({
  ...input, id, draft: true
}));
const mockPublish = jest.fn((view: Record<string, unknown>) => Promise.resolve({ ...view, draft: undefined }));
let mockCompose: (() => unknown) | undefined;
let mockOnEvent: ((event: unknown) => void) | undefined;
const mockBusy = ref(false);

const mockQuery: Record<string, string> = {};

jest.mock('vue-router', () => ({ useRoute: () => ({ query: mockQuery, params: { cluster: 'local' } }) }));
jest.mock('../../live/use-relay-conversation', () => ({
  useRelayConversation: (options: { compose?: () => unknown; onEvent?: (event: unknown) => void }) => {
    mockCompose = options.compose;
    mockOnEvent = options.onEvent;

    return {
      live: { turnCount: ref(0), failure: ref() }, busy: mockBusy, status: ref(''), ask: mockAsk, surfaceMessages: mockSurface
    };
  },
}));
jest.mock('../../host', () => ({
  A2uiHostDialogs:      { template: '<div />' },
  DEMO_INGRESS_DOMAIN:  'example',
  createClusterClient:  () => ({ get: () => Promise.resolve({ data: deployments }) }),
  useDashboardA2uiHost: () => ({
    catalogs: [],
    views:    {
      saveDraft: mockSaveDraft, save: mockSave, getDraft: mockGetDraft, updateDraft: mockUpdateDraft, publish: mockPublish
    }
  }),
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

describe('composeRun editing a draft', () => {
  const draft = {
    id: 'draft-abc', namespace: 'a2ui-views', aboutNamespace: 'a2ui-demo', title: 'Health', createdAt: '', source: 'Compose', messages: bound, pins: { card: { type: 'apps.deployment' } }, draft: true
  };

  beforeEach(() => {
    delete mockQuery.location;
    delete mockQuery.sample;
    mockQuery.draft = 'draft-abc';
    mockSurface.value = [];
    mockAsk.mockReset();
    mockSaveDraft.mockClear();
    mockUpdateDraft.mockClear();
    mockPublish.mockClear();
    mockGetDraft.mockReset();
    mockGetDraft.mockImplementation((id: string) => (id === draft.id ? draft : undefined));
  });

  afterAll(() => {
    delete mockQuery.draft;
    delete mockQuery.sample;
  });

  it('takes the location from the draft\'s placement', async() => {
    await mountRun();

    expect(mockCompose?.()).toStrictEqual({ location: 'workloadCard', kind: 'Deployment' });
  });

  it('previews the draft\'s messages', async() => {
    const wrapper = await mountRun();

    expect(wrapper.findComponent(TemplatePreview).props('messages')).toStrictEqual(bound);
  });

  it('previews on the resource the draft was opened from', async() => {
    mockQuery.sample = 'a2ui-demo/orders';
    const wrapper = await mountRun();

    expect(wrapper.findComponent(TemplatePreview).props('context')).toMatchObject({ name: 'orders' });
  });

  it('keeps the location fixed', async() => {
    const wrapper = await mountRun();

    expect(wrapper.find('[data-testid="a2ui-compose-location"]').attributes('disabled')).toBe('true');
  });

  it('updates the draft in place instead of saving a copy', async() => {
    const wrapper = await mountRun();

    await button(wrapper, 'a2ui-compose-save-draft')?.trigger('click');

    expect({ updated: mockUpdateDraft.mock.calls[0]?.[0], copies: mockSaveDraft.mock.calls.length }).toStrictEqual({ updated: 'draft-abc', copies: 0 });
  });

  it('publishes the updated draft', async() => {
    const wrapper = await mountRun();

    await button(wrapper, 'a2ui-compose-publish')?.trigger('click');
    await flush();

    expect(mockPublish.mock.calls[0]?.[0]).toMatchObject({
      id: 'draft-abc', title: 'Health', messages: bound
    });
  });

  it('gives the model the draft it is changing', async() => {
    const wrapper = await mountRun();

    wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-compose-describe')?.vm.$emit('update:value', 'Drop the memory tile');
    await nextTick();
    await wrapper.find('form').trigger('submit');
    const prompt = String(mockAsk.mock.calls[0]?.[0]);

    expect({ hasView: prompt.includes(JSON.stringify(bound)), endsWithChange: prompt.endsWith('The change: Drop the memory tile') }).toStrictEqual({ hasView: true, endsWithChange: true });
  });

  it('tells the page which draft it is editing', async() => {
    const wrapper = await mountRun();

    expect(wrapper.emitted('editing')).toStrictEqual([['Health']]);
  });

  it('stops editing once the draft is published', async() => {
    const wrapper = await mountRun();

    await button(wrapper, 'a2ui-compose-publish')?.trigger('click');
    await flush();

    expect(wrapper.emitted('editing')).toStrictEqual([['Health'], [undefined]]);
  });

  it('tells the page it is not editing when the draft is gone', async() => {
    mockQuery.draft = 'draft-gone';
    const wrapper = await mountRun();

    expect(wrapper.emitted('editing')).toStrictEqual([[undefined]]);
  });

  it('says so and starts a new view when the draft is gone', async() => {
    mockQuery.draft = 'draft-gone';
    const wrapper = await mountRun();

    expect({ warning: wrapper.find('[data-testid="a2ui-compose-draft-missing"]').exists(), preview: wrapper.findComponent(TemplatePreview).exists() }).toStrictEqual({ warning: true, preview: false });
  });
});

describe('composeRun model reply', () => {
  beforeAll(() => {
    config.global.renderStubDefaultSlot = true;
  });

  afterAll(() => {
    config.global.renderStubDefaultSlot = false;
  });

  beforeEach(() => {
    delete mockQuery.location;
    delete mockQuery.draft;
    delete mockQuery.sample;
    mockSurface.value = [];
    mockBusy.value = false;
    mockAsk.mockReset();
  });

  // Ask, let the model reply with text, optionally redraw, then finish.
  async function askAndReply(wrapper: Awaited<ReturnType<typeof mountRun>>, text: string, redraw?: unknown[]) {
    wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-compose-describe')?.vm.$emit('update:value', 'Add a table for Storage and Configs');
    await nextTick();
    await wrapper.find('form').trigger('submit');
    mockBusy.value = true;
    await nextTick();
    mockOnEvent?.({ type: 'text', text });
    if (redraw) {
      mockSurface.value = redraw;
    }
    mockBusy.value = false;
    await nextTick();
  }

  it('shows why the model could not make the change', async() => {
    const wrapper = await mountRun();

    await askAndReply(wrapper, 'No query can list the ConfigMaps a Deployment uses.');
    const banner = wrapper.find('[data-testid="a2ui-compose-reply"]');

    expect({ text: banner.text(), color: banner.attributes('color') }).toStrictEqual({ text: '%a2uiDemo.compose.replyUnchanged%', color: 'warning' });
  });

  it('passes the model\'s reply to the markdown renderer', async() => {
    const wrapper = await mountRun();

    await askAndReply(wrapper, 'No query can list the ConfigMaps a Deployment uses.');

    expect(wrapper.findComponent(MarkdownBlocks).props('blocks')).toStrictEqual([{ tag: 'p', segments: [{ text: 'No query can list the ConfigMaps a Deployment uses.' }] }]);
  });

  it('renders the model\'s bold text as bold, not asterisks', async() => {
    const wrapper = await mountRun();

    await askAndReply(wrapper, '**Total usage:** 7Mi');

    expect(wrapper.findComponent(MarkdownBlocks).props('blocks')[0].segments[0]).toStrictEqual({ text: 'Total usage:', strong: true });
  });

  it('shows what the model built when the view changed', async() => {
    const wrapper = await mountRun();

    await askAndReply(wrapper, 'Added a pods table.', bound);

    expect(wrapper.find('[data-testid="a2ui-compose-reply"]').attributes('color')).toBe('info');
  });

  it('clears the last reply when a new request starts', async() => {
    const wrapper = await mountRun();

    await askAndReply(wrapper, 'First answer.');
    wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-compose-describe')?.vm.$emit('update:value', 'Again');
    await nextTick();
    await wrapper.find('form').trigger('submit');

    expect(wrapper.find('[data-testid="a2ui-compose-reply"]').exists()).toBe(false);
  });
});

