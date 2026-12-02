import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import { Checkbox } from '@components/Form/Checkbox';
import A2uiSaveView from '../A2uiSaveView.vue';
import type { DashboardA2uiHost } from '../use-dashboard-a2ui-host';
import type { TemplateCheck } from '../view-context';

jest.mock('../nav-views', () => ({ refreshSavedViewsNav: jest.fn() }));

function mountSave(check?: TemplateCheck, views: Record<string, jest.Mock> = {}) {
  return shallowMount(A2uiSaveView, {
    props: {
      host:      { views } as unknown as DashboardA2uiHost,
      messages:  [{ version: '1.0' }],
      namespace: 'a2ui-demo',
      source:    'Investigate tab',
      prompt:    'What is navidrome made of?',
      resource:  {
        kind: 'Deployment', type: 'apps.deployment', name: 'navidrome'
      },
      template: check ? {
        kind: 'Deployment', type: 'apps.deployment', check
      } : undefined,
    },
    global: { stubs: { RcModal: { template: '<div><slot /><slot name="actions" :close="() => {}" /></div>' } } },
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

  it('saves a draft, not a ConfigMap, from the main button', async() => {
    const views = { saveDraft: jest.fn(() => ({ title: 'x', draft: true })), save: jest.fn() };
    const wrapper = mountSave({ ok: true }, views);

    await wrapper.findComponent(RcButton).trigger('click');
    await wrapper.findAllComponents(RcButton).find((b) => b.attributes('data-testid') === 'a2ui-save-view-confirm')?.trigger('click');

    expect({ drafts: views.saveDraft.mock.calls.length, published: views.save.mock.calls }).toStrictEqual({ drafts: 1, published: [] });
  });
});
