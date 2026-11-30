import { ResolvedBinding, WritableBinding } from '@a2ui/web_core/resolution';
import { toVueNodeProps } from '../node-props';

describe('toVueNodeProps', () => {
  it.each([
    ['a plain value', 'primary', 'primary'],
    ['a resolved binding', new ResolvedBinding('Ready 3/3'), 'Ready 3/3'],
    ['a writable binding', new WritableBinding('8080', jest.fn(), '/port'), '8080'],
    ['a binding to undefined', new ResolvedBinding(undefined), undefined],
  ])('passes %s through as its value', (_label, input, expected) => {
    expect(toVueNodeProps({ prop: input }).props).toStrictEqual({ prop: expected });
  });

  it('adds an update listener for a writable binding', () => {
    const set = jest.fn();
    const { listeners } = toVueNodeProps({ value: new WritableBinding('8080', set, '/port') });

    listeners['onUpdate:value']('9090');

    expect(set).toHaveBeenCalledWith('9090');
  });

  it('adds no listener for a read-only binding', () => {
    expect(toVueNodeProps({ text: new ResolvedBinding('hi') }).listeners).toStrictEqual({});
  });

  it('keeps actions callable', () => {
    const action = jest.fn();

    expect(toVueNodeProps({ action }).props.action).toBe(action);
  });

  it('maps accessibility fields to ARIA attributes', () => {
    const { aria, props } = toVueNodeProps({
      '@accessibility': { label: 'raw envelope' },
      accessibility:    {
        label:       new ResolvedBinding('Review'),
        description: new ResolvedBinding('Opens a preview'),
        live:        'polite',
        hidden:      new ResolvedBinding(true),
      },
    });

    expect({ aria, props }).toStrictEqual({
      aria: {
        'aria-label': 'Review', 'aria-description': 'Opens a preview', 'aria-live': 'polite', 'aria-hidden': 'true'
      },
      props: {},
    });
  });

  it.each([
    ['false', new ResolvedBinding(false)],
    ['undefined', new ResolvedBinding(undefined)],
    ['null', null],
  ])('omits an accessibility field that is %s', (_label, hidden) => {
    expect(toVueNodeProps({ accessibility: { hidden } }).aria).toStrictEqual({});
  });

  it('ignores accessibility fields it does not know', () => {
    expect(toVueNodeProps({ accessibility: { role: 'button' } }).aria).toStrictEqual({});
  });
});

describe('toVueNodeProps nested values', () => {
  it('unwraps bindings nested in arrays and objects, such as tab titles', () => {
    const child = { componentId: 'a' };

    expect(toVueNodeProps({ tabs: [{ title: new ResolvedBinding('Overview'), child }, { title: new WritableBinding('Logs', jest.fn(), '/t'), child }] }).props).toStrictEqual({ tabs: [{ title: 'Overview', child }, { title: 'Logs', child }] });
  });

  it('leaves functions and class instances alone', () => {
    const action = jest.fn();
    const date = new Date(0);

    expect(toVueNodeProps({ items: [{ action, date }] }).props).toStrictEqual({ items: [{ action, date }] });
  });
});
