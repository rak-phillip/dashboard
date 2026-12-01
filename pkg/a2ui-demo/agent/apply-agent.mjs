/* eslint-disable no-console */
// Create or update the "a2ui" AIAgentConfig ("Rancher (A2UI)") in rancher-ai-agent.
// It copies the built-in rancher agent's MCP server, tool set, CA and human validation list,
// and uses prompt.md plus the client capabilities as its system prompt.
// Usage: node apply-agent.mjs <kubeconfig> [--dry-run | --print]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { AGENT_NAMESPACE, PROMPT, clientCapabilities } from './lib.mjs';
import { gateActionsPrompt } from '../host/gate-prompt.mjs';

const [kubeconfig, mode] = process.argv.slice(2);

if (!kubeconfig) {
  console.error('Usage: node apply-agent.mjs <kubeconfig> [--dry-run | --print]');
  process.exit(2);
}

const kubectl = (args, input) => execFileSync('kubectl', ['--kubeconfig', kubeconfig, ...args], { input, encoding: 'utf8' });
const rancher = JSON.parse(kubectl(['-n', AGENT_NAMESPACE, 'get', 'aiagentconfig', 'rancher', '-o', 'json'])).spec;
const capabilities = await clientCapabilities();
const systemPrompt = `${ readFileSync(PROMPT, 'utf8') }\n${ gateActionsPrompt() }\n\n## Client capabilities\nThe only catalogs you may use:\n${ JSON.stringify(capabilities) }\n`;
const copied = Object.fromEntries(['authenticationType', 'caBundleRef', 'mcpURL', 'toolSet', 'humanValidationTools']
  .filter((key) => key in rancher)
  .map((key) => [key, rancher[key]]));

const agent = {
  apiVersion: 'ai.cattle.io/v1alpha1',
  kind:       'AIAgentConfig',
  metadata:   {
    name: 'a2ui', namespace: AGENT_NAMESPACE, labels: { 'a2ui.rancher.io/created-by': 'a2ui-demo' }
  },
  spec: {
    ...copied,
    builtIn:     false,
    enabled:     true,
    displayName: 'Rancher (A2UI)',
    description: 'Answers Kubernetes and Rancher questions with generated UI (A2UI) built from Rancher components. Hack week prototype; route here only when the user selects it.',
    systemPrompt,
  },
};

const manifest = JSON.stringify(agent, null, 1);

if (mode === '--print') {
  console.log(manifest);
} else {
  console.log(kubectl(['apply', ...(mode === '--dry-run' ? ['--dry-run=server'] : []), '-f', '-'], manifest).trim());
  console.log(`system prompt: ${ systemPrompt.length } characters`);
}
