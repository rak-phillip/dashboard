import { daysUntil, durationHours, projectCertificate, readyCondition } from '../certificate';

const certificate = {
  metadata: {
    name: 'shop-tls', namespace: 'a2ui-shop', annotations: { secret: 'no' }, managedFields: [{}]
  },
  spec: {
    dnsNames: ['shop.example'], issuerRef: { kind: 'Issuer', name: 'selfsigned' }, secretName: 'shop-tls', duration: '2160h', renewBefore: '24h'
  },
  status: {
    notAfter:    '2027-03-01T00:00:00Z',
    renewalTime: '2027-02-28T00:00:00Z',
    conditions:  [{
      type: 'Ready', status: 'True', reason: 'Ready', message: 'Certificate is up to date'
    }]
  },
};

describe('durationHours', () => {
  it.each([
    ['720h', 720],
    ['720h0m0s', 720],
    ['90m', 1.5],
    ['3600s', 1],
    ['', undefined],
    ['30 days', undefined],
    ['h', undefined],
  ])('reads %p as %p hours', (value, hours) => {
    expect(durationHours(value)).toStrictEqual(hours);
  });
});

describe('daysUntil', () => {
  it('counts whole days', () => {
    expect(daysUntil('2026-12-11T12:00:00Z', Date.parse('2026-12-01T00:00:00Z'))).toStrictEqual(10);
  });

  it('is undefined without a timestamp', () => {
    expect(daysUntil(undefined)).toBeUndefined();
  });
});

describe('projectCertificate', () => {
  it('keeps spec and status facts and leaves out annotations and managed fields', () => {
    expect(projectCertificate(certificate)).toStrictEqual({
      name:        'shop-tls',
      namespace:   'a2ui-shop',
      dnsNames:    ['shop.example'],
      issuerRef:   { kind: 'Issuer', name: 'selfsigned' },
      secretName:  'shop-tls',
      duration:    '2160h',
      renewBefore: '24h',
      ready:       {
        status: 'True', reason: 'Ready', message: 'Certificate is up to date'
      },
      notAfter:    '2027-03-01T00:00:00Z',
      renewalTime: '2027-02-28T00:00:00Z',
    });
  });

  it('finds the Ready condition', () => {
    expect(readyCondition(certificate)?.status).toStrictEqual('True');
  });
});
