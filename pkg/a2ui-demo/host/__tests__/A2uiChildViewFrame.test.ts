import { shallowRef } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import FileDiff from '@shell/components/FileDiff.vue';
import A2uiChildViewFrame from '../A2uiChildViewFrame.vue';
import type { DashboardA2uiHost } from '../use-dashboard-a2ui-host';

type View = DashboardA2uiHost['child']['view']['value'];

function mountFrame(view: View) {
  const close = jest.fn();
  const host = { child: { view: shallowRef(view), close } } as unknown as DashboardA2uiHost;
  const wrapper = shallowMount(A2uiChildViewFrame, { props: { host }, slots: { default: '<p class="answer">answer</p>' } });

  return { wrapper, close };
}

const diffView: View = {
  type:     'revisionDiff',
  pending:  false,
  name:     'orders',
  revision: 3,
  diff:     {
    ok: true, name: 'orders', from: 2, to: 3, before: { spec: { port: 8080 } }, after: { spec: { port: 8081 } }
  }
};

describe('a2uiChildViewFrame', () => {
  it('shows the answer when no child view is open', () => {
    const { wrapper } = mountFrame(undefined);

    expect({ child: wrapper.find('[data-testid="a2ui-child-view"]').exists(), answer: wrapper.find('.answer').isVisible() }).toStrictEqual({ child: false, answer: true });
  });

  it('keeps the answer mounted but hidden while a child view is open', () => {
    const { wrapper } = mountFrame(diffView);

    expect({ mounted: wrapper.find('.answer').exists(), visible: wrapper.find('.answer').isVisible() }).toStrictEqual({ mounted: true, visible: false });
  });

  it('diffs the two revisions\' templates', () => {
    const { wrapper } = mountFrame(diffView);
    const diff = wrapper.findComponent(FileDiff);

    expect({ orig: diff.props('orig'), neu: diff.props('neu') }).toStrictEqual({ orig: 'spec:\n  port: 8080\n', neu: 'spec:\n  port: 8081\n' });
  });

  it('goes back from the breadcrumb', async() => {
    const { wrapper, close } = mountFrame(diffView);

    await wrapper.findAllComponents(RcButton)[0].trigger('click');

    expect(close).toHaveBeenCalledWith();
  });

  it('shows no diff while the revisions load', () => {
    const { wrapper } = mountFrame({
      type: 'revisionDiff', pending: true, name: 'orders', revision: 3
    });

    expect(wrapper.findComponent(FileDiff).exists()).toBe(false);
  });
});
