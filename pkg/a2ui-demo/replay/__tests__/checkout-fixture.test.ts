import { nextTick } from 'vue';
import checkoutReadiness from '../../fixtures/checkout-readiness.json';
import type { Fixture } from '../fixture-player';
import { mountSession } from '../../a2ui-vue/__tests__/utils/host';
import { basicVueCatalog } from '../../a2ui-vue/basic';
import { dashboardVueCatalog } from '../../rancher-catalog';

const fixture = checkoutReadiness as Fixture;

describe('checkout readiness fixture', () => {
  it('replays through the Basic Vue catalog without protocol errors', async() => {
    const { wrapper, session, actions } = mountSession({ catalogs: [basicVueCatalog, dashboardVueCatalog] });
    const waitIndex = fixture.steps.findIndex((step) => step.waitFor);

    fixture.steps.slice(0, waitIndex).forEach((step) => session.process(step.messages));
    await nextTick();

    await wrapper.find('[data-a2ui-id="review_button"]').trigger('click');

    fixture.steps.slice(waitIndex).forEach((step) => session.process(step.messages));
    await nextTick();

    expect({
      errors:   session.errors.value,
      action:   actions.map(({ name, context }) => ({ name, context })),
      rollout:  wrapper.find('[data-a2ui-id="rollout_message"]').text(),
      liveAttr: wrapper.find('[data-a2ui-id="rollout_message"]').attributes('aria-live'),
    }).toStrictEqual({
      errors: [],
      action: [{
        name:    'review_patch',
        context: {
          kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', container: 'checkout', readinessProbePort: '8080'
        },
      }],
      rollout:  'checkout is ready. All 3 pods pass their readiness checks.',
      liveAttr: 'polite',
    });
  });
});
