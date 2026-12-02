import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import { Checkbox } from '@components/Form/Checkbox';
import A2uiSaveView from '../A2uiSaveView.vue';
import type { DashboardA2uiHost } from '../use-dashboard-a2ui-host';
import type { TemplateCheck } from '../view-context';

jest.mock('../nav-views', () => ({ refreshSavedViewsNav: jest.fn() }));

function mountSave(check?: TemplateCheck) {
  return shallowMount(A2uiSaveView, {
    props: {
      host:      {} as DashboardA2uiHost,
      messages:  [{ version: '1.0' }],
      namespace: 'a2ui-demo',
      source:    'Investigate tab',
      resource:  {
        kind: 'Deployment', type: 'apps.deployment', name: 'navidrome'
      },
      template: check ? {
        kind: 'Deployment', type: 'apps.deployment', check
      } : undefined,
    },
    global: { stubs: { RcModal: { template: '<div><slot /></div>' } } },
  });
}

const templateBox = (wrapper: ReturnType<typeof mountSave>) => wrapper.findAllComponents(Checkbox).find((c) => c.attributes('data-testid') === 'a2ui-save-view-template');

describe('a2uiSaveView', () => {
  it('preselects the template option for a surface that binds to /context', async() => {
    const wrapper = mountSave({ ok: true });

    await wrapper.findComponent(RcButton).trigger('click');

    expect(templateBox(wrapper)?.props('value')).toBe(true);
  });

  it('leaves the template option off for a surface that names this resource', async() => {
    const wrapper = mountSave({
      ok: false, reason: 'literal', found: ['navidrome']
    });

    await wrapper.findComponent(RcButton).trigger('click');

    expect(templateBox(wrapper)?.props('value')).toBe(false);
  });
});
