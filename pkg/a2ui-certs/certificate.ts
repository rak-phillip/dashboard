type Json = Record<string, any>;

export const CERTIFICATE_TYPE = 'cert-manager.io.certificate';
export const ISSUER_TYPE = 'cert-manager.io.issuer';

/** A Kubernetes object name (RFC 1123 subdomain). */
export const RESOURCE_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

/** cert-manager's Ready condition, or undefined while the Certificate has none. */
export function readyCondition(certificate: Json): Json | undefined {
  return (certificate?.status?.conditions ?? []).find((c: Json) => c.type === 'Ready');
}

/** Hours in a Go duration such as "720h", "720h0m0s" or "90m"; undefined when it isn't one. */
export function durationHours(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  const match = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);

  if (!text || !match || match.slice(1).every((part) => part === undefined)) {
    return undefined;
  }

  return Number(match[1] ?? 0) + Number(match[2] ?? 0) / 60 + Number(match[3] ?? 0) / 3600;
}

/** Days until a timestamp, rounded down; undefined without one. */
export function daysUntil(timestamp: unknown, now = Date.now()): number | undefined {
  const at = Date.parse(String(timestamp ?? ''));

  return Number.isNaN(at) ? undefined : Math.floor((at - now) / 86_400_000);
}

/**
 * What the model may see of a Certificate: its spec and status, without annotations, managed
 * fields or the Secret's contents (only the Secret's name). This is the extension's redaction.
 */
export function projectCertificate(certificate: Json): Json {
  const ready = readyCondition(certificate);

  return {
    name:        certificate?.metadata?.name,
    namespace:   certificate?.metadata?.namespace,
    dnsNames:    certificate?.spec?.dnsNames ?? [],
    issuerRef:   certificate?.spec?.issuerRef,
    secretName:  certificate?.spec?.secretName,
    duration:    certificate?.spec?.duration,
    renewBefore: certificate?.spec?.renewBefore,
    ready:       ready ? {
      status: ready.status, reason: ready.reason, message: String(ready.message ?? '').slice(0, 300)
    } : undefined,
    notAfter:    certificate?.status?.notAfter,
    renewalTime: certificate?.status?.renewalTime,
  };
}

/** What the model may see of an Issuer: which kind of issuer it is and whether it's ready, not its config. */
export function projectIssuer(issuer: Json): Json {
  const ready = readyCondition(issuer);
  const spec = issuer?.spec ?? {};

  return {
    name:      issuer?.metadata?.name,
    namespace: issuer?.metadata?.namespace,
    type:      ['selfSigned', 'ca', 'acme', 'vault', 'venafi'].find((key) => key in spec) ?? 'other',
    ready:     ready ? {
      status: ready.status, reason: ready.reason, message: String(ready.message ?? '').slice(0, 300)
    } : undefined,
  };
}
