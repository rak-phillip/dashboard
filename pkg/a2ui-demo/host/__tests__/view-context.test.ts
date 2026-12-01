import { checkTemplate, contextForResource, CONTEXT_PATH } from '../view-context';

const context = contextForResource('Deployment', {
  type: 'apps.deployment', metadata: { name: 'checkout', namespace: 'a2ui-demo' }, spec: { selector: { matchLabels: { app: 'checkout', tier: 'web' } } }
});

const components = (list: Record<string, unknown>[]) => [{ version: '1.0', updateComponents: { surfaceId: 's', components: list } }];

const bound = {
  id: 'summary', component: 'ResourceSummary', kind: { '@path': `${ CONTEXT_PATH }/kind` }, namespace: { '@path': `${ CONTEXT_PATH }/namespace` }, name: { '@path': `${ CONTEXT_PATH }/name` }
};

describe('contextForResource', () => {
  it('describes the workload, with its pod selector as equality terms', () => {
    expect(context).toStrictEqual({
      kind: 'Deployment', type: 'apps.deployment', name: 'checkout', namespace: 'a2ui-demo', podSelector: 'app=checkout,tier=web'
    });
  });

  it('gives an empty selector to a resource without one', () => {
    expect(contextForResource('Deployment', { metadata: { name: 'x', namespace: 'y' } }).podSelector).toStrictEqual('');
  });
});

describe('checkTemplate', () => {
  it('accepts a view that binds to the context and names nothing', () => {
    expect(checkTemplate(components([bound, {
      id: 'note', component: 'Text', text: 'Check readiness probes against container ports.'
    }]), context)).toStrictEqual({ ok: true });
  });

  it('rejects a view that never binds to the context', () => {
    expect(checkTemplate(components([{
      id: 'note', component: 'Text', text: 'Generic text'
    }]), context)).toStrictEqual({
      ok: false, reason: 'noContext', found: []
    });
  });

  it.each([
    ['the resource name in text', {
      id: 't', component: 'Text', text: 'checkout is not ready'
    }, ['checkout']],
    ['a pod name built from the resource name', {
      id: 'p', component: 'ResourceSummary', kind: 'Pod', name: 'checkout-7f77b76d55-h2hb7'
    }, ['checkout']],
    ['the namespace', {
      id: 'l', component: 'ResourceList', kind: 'Pod', namespace: 'a2ui-demo'
    }, ['a2ui-demo']],
  ])('rejects %p', (_, component, found) => {
    expect(checkTemplate(components([bound, component]), context)).toStrictEqual({
      ok: false, reason: 'literal', found
    });
  });

  it('checks values in the data model too', () => {
    const messages = [...components([bound]), {
      version:         '1.0',
      updateDataModel: {
        surfaceId: 's', path: '/', value: { workload: 'checkout' }
      }
    }];

    expect(checkTemplate(messages, context)).toStrictEqual({
      ok: false, reason: 'literal', found: ['checkout']
    });
  });

  it('ignores the context Dashboard itself writes', () => {
    const messages = [...components([bound]), {
      version:         '1.0',
      updateDataModel: {
        surfaceId: 's', path: CONTEXT_PATH, value: context
      }
    }];

    expect(checkTemplate(messages, context)).toStrictEqual({ ok: true });
  });

  it('does not match the name inside a longer word', () => {
    expect(checkTemplate(components([bound, {
      id: 't', component: 'Text', text: 'Run checkouts in a pipeline.'
    }]), context)).toStrictEqual({ ok: true });
  });
});
