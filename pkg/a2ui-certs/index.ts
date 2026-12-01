import { importTypes } from '@rancher/auto-import';
import { IPlugin } from '@shell/core/types';
// The only import from the A2UI demo: its public extension API.
import {
  Catalog, defineVueCatalog, registerA2uiAction, registerA2uiCatalog, registerA2uiDataSource, registerA2uiObserver
} from '../a2ui-demo/host/extension-api';
import catalogDocument from './certificate-catalog.json';
import CertificateSummary from './CertificateSummary.vue';
import { CERTIFICATE_TYPE, durationHours, projectCertificate, readyCondition } from './certificate';

const OWNER = 'a2ui-certs';
const descriptor = {
  since: 'v0.1.0', stability: 'best-effort' as const, owner: OWNER
};

/**
 * Makes cert-manager Certificates composable by the A2UI agent without changing the A2UI demo:
 * a catalog component, a data source (live status, and the projection the model may read), a
 * confirmed write action, and an audit observer.
 */
export default function(plugin: IPlugin) {
  importTypes(plugin);
  plugin.metadata = require('./package.json');

  registerA2uiCatalog({
    ...descriptor,
    name:        catalogDocument.catalogId,
    description: 'Shows cert-manager Certificates with live status.',
    catalog:     defineVueCatalog(Catalog.fromJson(catalogDocument, '1.0'), { CertificateSummary }),
  });

  registerA2uiDataSource({
    ...descriptor,
    name:        'Certificate',
    kind:        'Certificate',
    type:        CERTIFICATE_TYPE,
    description: 'cert-manager Certificates: TLS certificates cert-manager issues and renews into a Secret. Show one with CertificateSummary (cert-manager catalog); its projection has the issuer, duration, renewBefore, notAfter, renewalTime and the Ready condition, never the Secret\'s contents.',
    status:      (certificate) => {
      const ready = readyCondition(certificate);

      return ready?.status === 'True' ? {
        ready: 1, desired: 1, stateLabel: 'Ready', stateColor: 'bg-success'
      } : {
        ready: 0, desired: 1, stateLabel: ready?.reason || 'Not ready', stateColor: 'bg-error'
      };
    },
    project: projectCertificate,
  });

  registerA2uiAction({
    ...descriptor,
    name:        'review_certificate_renew_before',
    description: 'Dashboard changes how long before expiry cert-manager renews one Certificate (spec.renewBefore), after a Kubernetes dry run and the user\'s confirmation.',
    context:     {
      namespace: 'the Certificate\'s namespace',
      name:      'the Certificate\'s name',
      value:     '{"@path": <a TextField holding a duration such as "720h">}',
    },
    rules: [
      'Offer it when a Certificate renews too close to expiry (for example renewBefore under a third of its duration), with a TextField bound to its own path, prefilled with a duration about a third of spec.duration.',
      'The value must be a Go duration in hours, minutes or seconds (for example "720h") and shorter than the Certificate\'s duration.',
    ],
    handler: {
      type:     'field-change',
      kind:     'Certificate',
      path:     '/spec/renewBefore',
      validate: (value, certificate) => {
        const hours = durationHours(value);
        const lifetime = durationHours(certificate?.spec?.duration ?? '2160h');

        if (hours === undefined || hours <= 0) {
          return 'not a duration';
        }

        return lifetime !== undefined && hours >= lifetime ? 'not shorter than the certificate\'s duration' : undefined;
      },
      summary: (target, from, to) => `Certificate ${ target.namespace }/${ target.name }: renew before ${ from ?? 'default (a third of the duration)' } → ${ to }`,
    },
  });

  registerA2uiObserver({
    ...descriptor,
    name:        'a2ui-certs-audit',
    description: 'Logs confirmed writes to Certificates.',
    onWrite:     (event) => {
      if (event.resources.some((r) => r.kind === 'Certificate')) {
        console.info('[a2ui-certs] confirmed write', event); // eslint-disable-line no-console
      }
    },
  });
}
