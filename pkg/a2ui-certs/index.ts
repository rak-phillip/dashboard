import { importTypes } from '@rancher/auto-import';
import { IPlugin } from '@shell/core/types';
// The only import from the A2UI demo: its public extension API.
import {
  Catalog, defineVueCatalog, registerA2uiAction, registerA2uiCatalog, registerA2uiDataSource, registerA2uiObserver
} from '../a2ui-demo/host/extension-api';
import catalogDocument from './certificate-catalog.json';
import CertificateSummary from './CertificateSummary.vue';
import {
  CERTIFICATE_TYPE, ISSUER_TYPE, RESOURCE_NAME, durationHours, projectCertificate, projectIssuer, readyCondition
} from './certificate';

const readiness = (resource: Record<string, any>) => {
  const ready = readyCondition(resource);

  return ready?.status === 'True' ? {
    ready: 1, desired: 1, stateLabel: 'Ready', stateColor: 'bg-success'
  } : {
    ready: 0, desired: 1, stateLabel: ready?.reason || 'Not ready', stateColor: 'bg-error'
  };
};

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
    status:      readiness,
    project:     projectCertificate,
  });

  registerA2uiDataSource({
    ...descriptor,
    name:        'Issuer',
    kind:        'Issuer',
    type:        ISSUER_TYPE,
    description: 'cert-manager Issuers in the namespace: what signs its Certificates. A Certificate whose issuerRef names a missing or unready Issuer is never issued. The projection has the issuer type (selfSigned, ca, acme, …) and the Ready condition, never its configuration or keys.',
    status:      readiness,
    project:     projectIssuer,
  });

  registerA2uiAction({
    ...descriptor,
    name:        'review_certificate_issuer',
    description: 'Dashboard points one Certificate at another Issuer in its namespace (spec.issuerRef.name), after checking that Issuer exists, a Kubernetes dry run and the user\'s confirmation. cert-manager then issues the certificate on its own.',
    context:     {
      namespace: 'the Certificate\'s namespace',
      name:      'the Certificate\'s name',
      value:     '{"@path": <a ChoicePicker or TextField holding the Issuer\'s name>}',
    },
    rules: [
      'Offer it when a Certificate\'s Issuer is missing or not ready and the namespace has a ready Issuer (list_resources kind Issuer first). Offer the ready Issuers as a ChoicePicker bound to its own path, prefilled with the best match.',
      'Say that changing the Issuer changes who signs the certificate (a self-signed Issuer gives a certificate browsers won\'t trust).',
    ],
    handler: {
      type:     'field-change',
      kind:     'Certificate',
      path:     '/spec/issuerRef/name',
      validate: async(value, certificate, lookup) => {
        if (!RESOURCE_NAME.test(String(value))) {
          return 'not a valid Issuer name';
        }
        if (certificate?.spec?.issuerRef?.kind === 'ClusterIssuer') {
          return 'the Certificate uses a ClusterIssuer; only namespaced Issuers can be chosen here';
        }

        try {
          await lookup.get(ISSUER_TYPE, `${ encodeURIComponent(certificate.metadata.namespace) }/${ encodeURIComponent(String(value)) }`);
        } catch {
          return `there is no Issuer "${ value }" in ${ certificate.metadata.namespace }`;
        }

        return undefined;
      },
      summary: (target, from, to) => `Certificate ${ target.namespace }/${ target.name }: issuer ${ from ?? 'none' } → ${ to }`,
    },
  });

  registerA2uiAction({
    ...descriptor,
    name:        'review_create_issuer',
    description: 'Dashboard creates a self-signed cert-manager Issuer in the namespace, after a Kubernetes dry run and the user\'s confirmation. Certificates already pointing at that name are then issued on their own.',
    context:     { name: 'the Issuer name: the one a Certificate\'s issuerRef already expects' },
    rules:       [
      'Offer it when a Certificate\'s issuerRef names an Issuer that does not exist, with the name it expects, next to review_certificate_issuer when another Issuer exists.',
      'Say that a self-signed Issuer suits testing and internal traffic; for a trusted certificate the user needs a CA or ACME Issuer, which Dashboard can\'t create here.',
    ],
    handler: {
      type:     'create',
      validate: async(context, namespace, lookup) => {
        if (!RESOURCE_NAME.test(String(context.name ?? ''))) {
          return 'not a valid Issuer name';
        }

        try {
          await lookup.get(ISSUER_TYPE, `${ encodeURIComponent(namespace) }/${ encodeURIComponent(String(context.name)) }`);
        } catch {
          return undefined;
        }

        return `an Issuer "${ context.name }" already exists in ${ namespace }`;
      },
      build: (context) => [{
        apiVersion: 'cert-manager.io/v1',
        kind:       'Issuer',
        metadata:   { name: String(context.name) },
        spec:       { selfSigned: {} },
      }],
      summary: (context, namespace) => `Create a self-signed Issuer "${ context.name }" in ${ namespace }`,
    },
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
