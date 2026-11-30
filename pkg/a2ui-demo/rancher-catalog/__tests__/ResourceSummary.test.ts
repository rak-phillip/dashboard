import { defineComponent, ref } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { BadgeState } from '@components/BadgeState';
import ResourceSummary from '../ResourceSummary.vue';
import {
  dashboardSchemaCatalog, DASHBOARD_CATALOG_ID, LIVE_RESOURCE_KEY, type LiveResourceResolver, type LiveResourceStatus
} from '..';

const mockRoute = { params: { cluster: 'local' as string | undefined } };

jest.mock('vue-router', () => ({ useRoute: () => mockRoute }));

const CHECKOUT = {
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', ready: 0, desired: 3
};

const RouterLinkStub = defineComponent({
  name:     'RouterLink',
  props:    { to: { type: Object, default: undefined } },
  template: '<a data-testid="resource-summary-link"><slot /></a>',
});

function mountSummary(props: Record<string, unknown>, resolver?: LiveResourceResolver) {
  return shallowMount(ResourceSummary, {
    props,
    global: {
      stubs:   { 'router-link': RouterLinkStub },
      provide: resolver ? { [LIVE_RESOURCE_KEY as symbol]: resolver } : {},
    },
  });
}

describe('resourceSummary', () => {
  beforeEach(() => {
    mockRoute.params.cluster = 'local';
  });

  it.each([
    ['Deployment', 'apps.deployment'],
    ['StatefulSet', 'apps.statefulset'],
    ['DaemonSet', 'apps.daemonset'],
    ['Pod', 'pod'],
  ])('links a %s to its Dashboard detail page', (kind, resource) => {
    const link = mountSummary({ ...CHECKOUT, kind }).findComponent(RouterLinkStub);

    expect(link.props('to')).toStrictEqual({
      name:   'c-cluster-product-resource-namespace-id',
      params: {
        cluster: 'local', product: 'explorer', resource, namespace: 'a2ui-demo', id: 'checkout'
      },
    });
  });

  it.each([
    ['an unknown kind', { kind: 'CustomThing' }],
    ['no kind', { kind: undefined }],
    ['no namespace', { namespace: undefined }],
    ['no name', { name: undefined }],
  ])('shows plain text, not a link, for %s', (_label, override) => {
    const wrapper = mountSummary({ ...CHECKOUT, ...override });

    expect(wrapper.find('[data-testid="resource-summary-link"]').exists()).toBe(false);
  });

  it('shows plain text when the page has no cluster in its route', () => {
    mockRoute.params.cluster = undefined;

    expect(mountSummary(CHECKOUT).find('[data-testid="resource-summary-link"]').exists()).toBe(false);
  });

  it.each([
    [0, 3, 'bg-warning'],
    [2, 3, 'bg-warning'],
    [3, 3, 'bg-success'],
    [0, 0, 'bg-warning'],
  ])('colors %i of %i ready as %s', (ready, desired, color) => {
    const badge = mountSummary({
      ...CHECKOUT, ready, desired
    }).findComponent(BadgeState);

    expect(badge.props('color')).toBe(color);
  });

  it('omits the badge without replica counts', () => {
    expect(mountSummary({
      ...CHECKOUT, ready: undefined, desired: undefined
    }).findComponent(BadgeState).exists()).toBe(false);
  });

  it('reactively overrides static counts when a live resource status provider is injected', async() => {
    const live = ref<LiveResourceStatus | undefined>({ ready: 0, desired: 3 });
    const wrapper = mountSummary(CHECKOUT, () => live.value);

    expect(wrapper.findComponent(BadgeState).props('color')).toBe('bg-warning');

    live.value = { ready: 3, desired: 3 };
    await wrapper.vm.$nextTick();

    expect(wrapper.findComponent(BadgeState).props('color')).toBe('bg-success');
  });

  it('shows a disabled Replaced badge when the live provider marks a resource missing', () => {
    const wrapper = mountSummary(
      {
        kind: 'Pod', namespace: 'a2ui-demo', name: 'checkout-old', ready: 0, desired: 1
      },
      () => ({
        ready: 0, desired: 1, missing: true
      })
    );

    expect(wrapper.findComponent(BadgeState).props('color')).toBe('bg-disabled');
  });

  describe('catalog schema', () => {
    const schema = dashboardSchemaCatalog.components.get('ResourceSummary')!.schema;

    it('uses the Dashboard catalog id', () => {
      expect(DASHBOARD_CATALOG_ID).toBe('urn:rancher:a2ui:catalog:dashboard:v1');
    });

    it('accepts data bindings', () => {
      expect(schema.safeParse({
        kind: 'Deployment', namespace: { '@path': '/w/ns' }, name: 'checkout', ready: { '@path': '/w/ready' }
      }).success).toBe(true);
    });

    it.each(['kind', 'namespace', 'name'])('requires %s', (field) => {
      const value: Record<string, unknown> = { ...CHECKOUT };

      delete value[field];

      expect(schema.safeParse(value).success).toBe(false);
    });
  });
});
