import {
  a2uiRegistry, actionFor, dataSourceFor, describeForModel, notifyWrite, registerA2uiAction, registerA2uiDataSource, registerA2uiObserver, resetA2uiRegistry, type A2uiActionExtension, type A2uiDataSource
} from '../extensions';
import { planFieldChange, readPointer } from '../field-change';

const base = {
  description: 'd', since: 'v0.1.0', stability: 'best-effort' as const, owner: 'test-ext'
};

const certificates: A2uiDataSource = {
  ...base,
  name:    'Certificate',
  kind:    'Certificate',
  type:    'cert-manager.io.certificate',
  status:  (r) => ({ ready: r.status?.ready ? 1 : 0, desired: 1 }),
  project: (r) => ({ name: r.metadata.name }),
};

const renewBefore: A2uiActionExtension = {
  ...base,
  name:    'review_certificate_renew_before',
  context: { name: 'the Certificate', value: 'a duration such as 720h' },
  rules:   ['Offer it when a Certificate renews too late.'],
  handler: {
    type:     'field-change',
    kind:     'Certificate',
    path:     '/spec/renewBefore',
    validate: (value) => (/^\d+h$/.test(String(value)) ? undefined : 'not a duration'),
    summary:  (target, from, to) => `${ target.namespace }/${ target.name }: renew before ${ from ?? 'default' } → ${ to }`,
  },
};

const live = {
  apiVersion: 'cert-manager.io/v1',
  kind:       'Certificate',
  metadata:   {
    name: 'shop-tls', namespace: 'a2ui-shop', resourceVersion: '42'
  },
  spec: { duration: '2160h', renewBefore: '360h' },
};

describe('a2ui registry', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetA2uiRegistry();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => warn.mockRestore());

  it('keeps the first data source for a kind and warns about a second', () => {
    registerA2uiDataSource(certificates);
    registerA2uiDataSource({ ...certificates, owner: 'other-ext' });

    expect({
      owner: dataSourceFor('Certificate')?.owner, count: a2uiRegistry().dataSources.length, warned: warn.mock.calls.length
    }).toStrictEqual({
      owner: 'test-ext', count: 1, warned: 1
    });
  });

  it('refuses a data source for Secrets', () => {
    registerA2uiDataSource({
      ...certificates, name: 'Secret', kind: 'Secret', type: 'secret'
    });

    expect(dataSourceFor('Secret')).toBeUndefined();
  });

  it('keeps the first action for a name', () => {
    registerA2uiAction(renewBefore);
    registerA2uiAction({ ...renewBefore, owner: 'other-ext' });

    expect(actionFor('review_certificate_renew_before')?.owner).toStrictEqual('test-ext');
  });

  it('describes resources and actions for the model without their code', () => {
    registerA2uiDataSource(certificates);
    registerA2uiAction(renewBefore);

    expect(describeForModel()).toStrictEqual({
      resources: [{
        kind: 'Certificate', description: 'd', owner: 'test-ext'
      }],
      actions: [{
        name: 'review_certificate_renew_before', summary: 'd', context: renewBefore.context, rules: renewBefore.rules
      }],
    });
  });

  it('tells every observer about a write, even when one throws', () => {
    const seen = jest.fn();

    registerA2uiObserver({
      ...base,
      name:    'broken',
      onWrite: () => {
        throw new Error('boom');
      }
    });
    registerA2uiObserver({
      ...base, name: 'audit', onWrite: seen
    });
    const event = {
      type: 'change' as const, action: 'review_change', resources: []
    };

    notifyWrite(event);

    expect(seen).toHaveBeenCalledWith(event);
  });
});

describe('planFieldChange', () => {
  it('reads JSON Pointers, including escaped segments', () => {
    expect([readPointer(live, '/spec/renewBefore'), readPointer({ a: { 'b/c': 1 } }, '/a/b~1c'), readPointer(live, '/spec/missing/deep')]).toStrictEqual(['360h', 1, undefined]);
  });

  it('replaces the field behind resourceVersion and current-value guards', () => {
    const plan = planFieldChange(renewBefore, 'cert-manager.io.certificate', live, '720h');

    expect(plan.ok && {
      guards: plan.guards, operations: plan.operations, type: plan.type, summary: plan.summary, target: plan.target
    }).toStrictEqual({
      guards: [{
        op: 'test', path: '/metadata/resourceVersion', value: '42'
      }, {
        op: 'test', path: '/spec/renewBefore', value: '360h'
      }],
      operations: [{
        op: 'replace', path: '/spec/renewBefore', value: '720h'
      }],
      type:    'cert-manager.io.certificate',
      summary: 'a2ui-shop/shop-tls: renew before 360h → 720h',
      target:  {
        kind: 'Certificate', namespace: 'a2ui-shop', name: 'shop-tls'
      },
    });
  });

  it('adds the field when it is unset, guarded by resourceVersion only', () => {
    const plan = planFieldChange(renewBefore, 'cert-manager.io.certificate', { ...live, spec: { duration: '2160h' } }, '720h');

    expect(plan.ok && { guards: plan.guards.length, op: plan.operations[0].op }).toStrictEqual({ guards: 1, op: 'add' });
  });

  it.each([
    ['an invalid value', '30 days', 'unsupportedChange'],
    ['a non-scalar value', { h: 720 }, 'unsupportedChange'],
    ['the current value', '360h', 'unchanged'],
  ])('rejects %p', (_, value, reason) => {
    expect(planFieldChange(renewBefore, 'cert-manager.io.certificate', live, value)).toStrictEqual({ ok: false, reason });
  });
});
