/**
 * The `checkout` Deployment from `demo-cluster/checkout.yaml`, as Dashboard would
 * read it from the cluster. In replay mode it stands in for the live object, so
 * the patch review is computed from resource data rather than from anything the
 * agent said. The live mode (day 4) reads the real Deployment instead.
 */
export const RECORDED_CHECKOUT_DEPLOYMENT = {
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name:      'checkout',
    namespace: 'a2ui-demo',
    labels:    { app: 'checkout' },
  },
  spec: {
    replicas: 3,
    selector: { matchLabels: { app: 'checkout' } },
    template: {
      metadata: { labels: { app: 'checkout' } },
      spec:     {
        containers: [
          {
            name:           'checkout',
            image:          'nginxinc/nginx-unprivileged:1.27-alpine',
            ports:          [{ name: 'http', containerPort: 8080 }],
            readinessProbe: {
              httpGet:             { path: '/', port: 8081 },
              initialDelaySeconds: 2,
              periodSeconds:       5,
            },
            resources: {
              requests: { cpu: '10m', memory: '16Mi' },
              limits:   { memory: '64Mi' },
            },
          },
        ],
      },
    },
  },
};
