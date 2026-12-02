import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { RcSection } from '@components/RcSection';
import Section from '../Section.vue';
import { DASHBOARD_CATALOG_ID, dashboardVueCatalog, rancherVueCatalog } from '..';
import { createSurface, mountSession, updateComponents } from '../../a2ui-vue/__tests__/utils/host';

function section(props: Record<string, unknown> = {}) {
  return shallowMount(Section, { props }).findComponent(RcSection);
}

describe('dashboard Section', () => {
  it('renders a titled section with RcSection\'s header', () => {
    const rc = section({ title: 'Basics' });

    expect({
      mode: rc.props('mode'), title: rc.props('title'), type: rc.props('type')
    }).toStrictEqual({
      mode: 'with-header', title: 'Basics', type: 'secondary'
    });
  });

  it('drops the header without a title', () => {
    expect(section().props('mode')).toBe('no-header');
  });

  it('never sets a background, so RcSection alternates it from its parent', () => {
    expect(section({ title: 'Basics', type: 'primary' }).props('background')).toBeUndefined();
  });

  it.each([
    ['primary', 'secondary'],
    ['secondary', 'secondary'],
    ['loud', 'secondary'],
    [undefined, 'secondary'],
  ])('with a title maps type %p to %p', (type, expected) => {
    expect(section({ title: 'x', type }).props('type')).toBe(expected);
  });

  it('keeps an untitled primary section flush with the page', () => {
    expect(section({ type: 'primary' }).props('type')).toBe('primary');
  });

  it.each([
    [{ title: 'Advanced', expandable: true }, true],
    [{ expandable: true }, false],
    [{ title: 'Advanced' }, false],
  ])('with %p is expandable: %p', (props, expected) => {
    expect(section(props).props('expandable')).toBe(expected);
  });

  it('starts collapsed when the agent asks for it', () => {
    expect(section({
      title: 'Advanced', expandable: true, expanded: false
    }).props('expanded')).toBe(false);
  });

  it('defaults to expanded', () => {
    expect(section({ title: 'Advanced', expandable: true }).props('expanded')).toBe(true);
  });
});

describe('section in an agent surface', () => {
  const COMPONENTS = [
    {
      id: 'root', component: 'Section', '@catalogId': DASHBOARD_CATALOG_ID, title: 'Traffic path', children: ['intro', 'link']
    },
    {
      id: 'intro', component: 'Text', text: 'Two links are broken.'
    },
    {
      id: 'link', component: 'Section', '@catalogId': DASHBOARD_CATALOG_ID, title: { '@path': '/linkTitle' }, type: 'primary', children: ['detail']
    },
    {
      id: 'detail', component: 'Text', text: 'targetPort 80, container listens on 8080'
    },
  ];

  async function render() {
    const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog] });

    mounted.session.process([...createSurface({ linkTitle: 'Service' }), ...updateComponents(COMPONENTS)]);
    await nextTick();

    return mounted;
  }

  it('renders nested sections with their children and bound titles', async() => {
    const { wrapper, session } = await render();
    const sections = wrapper.findAllComponents(RcSection);

    expect({
      errors: session.errors.value,
      titles: sections.map((s) => s.props('title')),
      types:  sections.map((s) => s.props('type')),
      text:   wrapper.text().includes('container listens on 8080'),
    }).toStrictEqual({
      errors: [], titles: ['Traffic path', 'Service'], types: ['secondary', 'secondary'], text: true
    });
  });

  it('accepts a weight on Dashboard components inside a Row and grows the Section by it', async() => {
    const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog] });

    mounted.session.process([...createSurface({}), ...updateComponents([
      {
        id: 'root', component: 'Row', children: ['left', 'summary']
      },
      {
        id: 'left', component: 'Section', '@catalogId': DASHBOARD_CATALOG_ID, title: 'Left', weight: 2, children: ['note']
      },
      {
        id: 'note', component: 'Text', text: 'x'
      },
      {
        id: 'summary', component: 'ResourceSummary', '@catalogId': DASHBOARD_CATALOG_ID, kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', ready: 0, desired: 3, weight: 1
      },
    ])]);
    await nextTick();

    expect({
      errors: mounted.session.errors.value,
      flex:   (mounted.wrapper.find('.a2ui-section').element as HTMLElement).style.flex,
    }).toStrictEqual({ errors: [], flex: '2 1 0px' });
  });

  it('alternates backgrounds from the outer section', async() => {
    const { wrapper } = await render();

    expect(wrapper.findAll('.a2ui-section').map((el) => ['bg-primary', 'bg-secondary'].find((c) => el.classes().includes(c)))).toStrictEqual(['bg-primary', 'bg-secondary']);
  });
});
