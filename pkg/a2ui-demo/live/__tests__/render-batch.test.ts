import { applyRenderBatch } from '../render-batch';
import { mountSession, SURFACE_ID } from '../../a2ui-vue/__tests__/utils/host';
import { BASIC_CATALOG_ID } from '../../a2ui-vue/basic';

const create = { version: '1.0', createSurface: { surfaceId: SURFACE_ID, catalogId: BASIC_CATALOG_ID } };
const components = (id: string) => ({
  version:          '1.0',
  updateComponents: {
    surfaceId:  SURFACE_ID,
    components: [{
      id: 'root', component: 'Text', text: id
    }]
  }
});

describe('applyRenderBatch', () => {
  it('lets a corrected retry create the surface again after a partly applied batch', () => {
    const { session } = mountSession();
    const failed = applyRenderBatch(session, [create, {
      version:          '1.0',
      updateComponents: {
        surfaceId:  SURFACE_ID,
        components: [{
          id: 'bad-id', component: 'Text', text: 'x'
        }]
      }
    }]);
    const retried = applyRenderBatch(session, [create, components('fixed')]);

    expect({ failedCodes: failed.map(({ code }) => code), retried }).toStrictEqual({ failedCodes: ['VALIDATION_FAILED'], retried: [] });
  });

  it('replaces the surface content on a full redraw', () => {
    const { session } = mountSession();

    applyRenderBatch(session, [create, components('first')]);
    applyRenderBatch(session, [create, components('second')]);

    expect(session.surfaces.value.map(({ id }) => id)).toStrictEqual([SURFACE_ID]);
  });

  it('updates an existing surface in place when the batch has no createSurface', () => {
    const { session } = mountSession();

    applyRenderBatch(session, [create, components('first')]);

    expect(applyRenderBatch(session, [components('second')])).toStrictEqual([]);
  });
});
