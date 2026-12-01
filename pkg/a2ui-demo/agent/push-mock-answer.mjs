/* eslint-disable no-console */
// Queue one scripted answer with an <a2ui> surface in llm-mock (only when the agent runs with
// llmMock.enabled=true). The next prompt sent to rancher-ai-agent streams it back.
// Usage: node push-mock-answer.mjs <kubeconfig>
import { BASIC_CATALOG_ID, readKubeconfig, serviceUrl } from './lib.mjs';

const kubeconfig = process.argv[2];

if (!kubeconfig) {
  console.error('Usage: node push-mock-answer.mjs <kubeconfig>');
  process.exit(2);
}

const { origin, token } = readKubeconfig(kubeconfig);
const DASHBOARD = 'urn:rancher:a2ui:catalog:dashboard:v1';
const surfaceId = `checkout_${ Date.now() }`;
const messages = [
  { version: '1.0', createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID } },
  {
    version:          '1.0',
    updateComponents: {
      surfaceId,
      components: [
        {
          id: 'root', component: 'Column', align: 'stretch', children: ['section']
        },
        {
          id: 'section', component: 'Section', '@catalogId': DASHBOARD, title: 'checkout is not ready', children: ['summary', 'cause', 'probe', 'actions']
        },
        {
          id: 'summary', component: 'ResourceSummary', '@catalogId': DASHBOARD, kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', ready: 0, desired: 3
        },
        { id: 'cause', component: 'Text', text: 'All 3 pods fail their readiness probe: it checks port **8081**, but nginx listens on **8080** ("connection refused").' },
        {
          id: 'probe', component: 'CodeBlock', '@catalogId': DASHBOARD, title: 'Current readiness probe', language: 'yaml', content: 'readinessProbe:\n  httpGet:\n    path: /\n    port: 8081'
        },
        { id: 'actions', component: 'Row', children: ['fix', 'inventory'] },
        {
          id: 'fix', component: 'Button', variant: 'primary', child: 'fix_label', action: { event: { name: 'review_probe_fix', context: { namespace: 'a2ui-demo', name: 'checkout', port: 8080 } } }
        },
        { id: 'fix_label', component: 'Text', text: 'Review a fix' },
        {
          id: 'inventory', component: 'Button', child: 'inventory_label', action: { event: { name: 'investigate', context: { namespace: 'a2ui-demo', name: 'inventory' } } }
        },
        { id: 'inventory_label', component: 'Text', text: 'Investigate inventory' },
      ],
    },
  },
];

const text = `I checked the checkout Deployment in a2ui-demo.\n<a2ui>${ JSON.stringify(messages) }</a2ui>\nWant me to prepare the probe fix?`;
const chunks = [];

for (let i = 0; i < text.length; i += 120) {
  chunks.push(text.slice(i, i + 120));
}

const res = await fetch(`${ serviceUrl(origin, 'llm-mock') }/v1/control/push`, {
  method:  'POST',
  headers: { 'Content-Type': 'application/json', Cookie: `R_SESS=${ token }` },
  body:    JSON.stringify({ text: { chunks } }),
});

console.log(`push ${ res.status }: ${ chunks.length } chunks, surface ${ surfaceId }`);
