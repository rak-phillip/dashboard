import { nextTick } from 'vue';
import { NodeResolver } from '@a2ui/web_core/resolution';
import {
  createSurface, mountSession, updateComponents, updateData, SURFACE_ID
} from './utils/host';

const FORM = [
  {
    id: 'root', component: 'Column', children: ['title', 'port', 'echo', 'submit']
  },
  {
    id: 'title', component: 'Text', text: { '@path': '/title' }
  },
  {
    id: 'port', component: 'TextField', label: 'Port', value: { '@path': '/port' }
  },
  {
    id: 'echo', component: 'Text', text: { '@path': '/port' }
  },
  {
    id:               'submit',
    component:        'Button',
    child:            'submit_label',
    action:           { event: { name: 'submit', context: { port: { '@path': '/port' } } } },
    '@accessibility': { label: 'Submit the port' },
  },
  {
    id: 'submit_label', component: 'Text', text: 'Submit'
  },
];

async function renderForm(attachTo?: HTMLElement) {
  const mounted = mountSession({ attachTo });

  mounted.session.process([...createSurface({ title: 'First', port: '8081' }), ...updateComponents(FORM)]);
  await nextTick();

  return mounted;
}

const byId = (wrapper: ReturnType<typeof mountSession>['wrapper'], id: string) => wrapper.find(`[data-a2ui-id="${ id }"]`);

describe('a2uiSurface', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    jest.restoreAllMocks();
  });

  it('renders the component tree from agent messages', async() => {
    const { wrapper, session } = await renderForm();

    expect(session.errors.value).toStrictEqual([]);
    expect(byId(wrapper, 'title').text()).toBe('First');
    expect(byId(wrapper, 'port').find('label').text()).toBe('Port');
  });

  it('updates bound text in place when the data model changes', async() => {
    const { wrapper, session } = await renderForm();
    const before = byId(wrapper, 'title').element;

    session.process(updateData('/title', 'Second'));
    await nextTick();

    expect(byId(wrapper, 'title').element).toBe(before);
    expect(byId(wrapper, 'title').text()).toBe('Second');
  });

  it('writes input back to the data model and re-renders other bindings', async() => {
    const { wrapper } = await renderForm();

    await byId(wrapper, 'port').find('input').setValue('8080');

    expect(byId(wrapper, 'echo').text()).toBe('8080');
  });

  it('keeps focus and the input element while typing', async() => {
    const { wrapper } = await renderForm(container);
    const input = byId(wrapper, 'port').find('input');

    (input.element as HTMLInputElement).focus();
    await input.setValue('80');

    expect(document.activeElement).toBe(byId(wrapper, 'port').find('input').element);
    expect(byId(wrapper, 'port').find('input').element).toBe(input.element);
  });

  it('keeps focus when an unrelated update streams in', async() => {
    const { wrapper, session } = await renderForm(container);
    const input = byId(wrapper, 'port').find('input');

    (input.element as HTMLInputElement).focus();
    session.process(updateData('/title', 'Streamed'));
    session.process(updateComponents([{
      id: 'root', component: 'Column', children: ['title', 'note', 'port', 'echo', 'submit']
    }, {
      id: 'note', component: 'Text', text: 'New sibling'
    }]));
    await nextTick();

    expect(byId(wrapper, 'note').text()).toBe('New sibling');
    expect(byId(wrapper, 'port').find('input').element).toBe(input.element);
    expect(document.activeElement).toBe(input.element);
  });

  it('dispatches the button action with its resolved context', async() => {
    const { wrapper, actions } = await renderForm();

    await byId(wrapper, 'port').find('input').setValue('8080');
    await byId(wrapper, 'submit').trigger('click');

    expect(actions.map(({ name, surfaceId, context }) => ({
      name, surfaceId, context
    }))).toStrictEqual([{
      name: 'submit', surfaceId: SURFACE_ID, context: { port: '8080' }
    }]);
  });

  it('maps @accessibility to ARIA attributes on the rendered component', async() => {
    const { wrapper } = await renderForm();

    expect(byId(wrapper, 'submit').attributes('aria-label')).toBe('Submit the port');
  });

  it('renders a visible problem and reports an error for a component outside the catalog', async() => {
    const { wrapper, session } = await renderForm();

    session.process(updateComponents([{
      id: 'root', component: 'Column', children: ['title', 'pic']
    }, {
      id: 'pic', component: 'Image', url: 'https://example.com/a.png'
    }]));
    await nextTick();

    expect(session.errors.value.map(({ code }) => code)).toStrictEqual(['UNKNOWN_COMPONENT_TYPE']);
    expect(byId(wrapper, 'pic').attributes('role')).toBe('note');
  });

  it('reports a rejected message once', async() => {
    const { session } = await renderForm();

    const returned = session.process(updateComponents([{
      id: 'root', component: 'List', children: { template: 'row' }
    }]));

    await nextTick();

    expect(session.errors.value.map(({ code }) => code)).toStrictEqual(['VALIDATION_FAILED']);
    expect(returned).toStrictEqual(session.errors.value);
  });

  it('disposes the node resolver on unmount', async() => {
    const dispose = jest.spyOn(NodeResolver.prototype, 'dispose');
    const { wrapper } = await renderForm();

    wrapper.unmount();

    expect(dispose).toHaveBeenCalledWith();
  });

  it('moves focus to the surface when an update removes the focused element', async() => {
    const { wrapper, session } = await renderForm(container);

    (byId(wrapper, 'port').find('input').element as HTMLInputElement).focus();
    session.process(updateComponents([{
      id: 'root', component: 'Column', children: ['title', 'echo']
    }]));
    await nextTick();
    await Promise.resolve();

    expect(document.activeElement).toBe(wrapper.find('.a2ui-surface').element);
  });

  it('leaves focus alone when the focused element survives an update', async() => {
    const { wrapper, session } = await renderForm(container);
    const input = byId(wrapper, 'port').find('input').element as HTMLInputElement;

    input.focus();
    session.process(updateComponents([{
      id: 'root', component: 'Column', children: ['port', 'title']
    }]));
    await nextTick();
    await Promise.resolve();

    expect(document.activeElement).toBe(input);
  });

  it('moves focus to the surface when an update disables the focused button', async() => {
    const { wrapper, session } = await renderForm(container);

    (byId(wrapper, 'submit').element as HTMLButtonElement).focus();
    session.process(updateComponents([{
      id:        'submit',
      component: 'Button',
      child:     'submit_label',
      action:    { event: { name: 'submit' } },
      '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/missing' } } }, message: 'Not yet' }],
    }]));
    await nextTick();
    await Promise.resolve();

    expect({
      disabled: (byId(wrapper, 'submit').element as HTMLButtonElement).disabled,
      focused:  document.activeElement === wrapper.find('.a2ui-surface').element,
    }).toStrictEqual({ disabled: true, focused: true });
  });

  it('does not pull focus back after the user points elsewhere', async() => {
    const { wrapper, session } = await renderForm(container);
    const input = byId(wrapper, 'port').find('input').element as HTMLInputElement;

    input.focus();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    input.blur();
    session.process(updateComponents([{
      id: 'root', component: 'Column', children: ['title', 'echo']
    }]));
    await nextTick();
    await Promise.resolve();

    expect(document.activeElement).toBe(document.body);
  });
});
