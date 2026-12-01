/* eslint-disable no-console */
// Send prompts to the a2ui agent, collect each streamed answer and validate its <a2ui> block
// with web_core against the catalogs Liz renders. Exits non-zero if any run fails.
// Usage: node e2e.mjs <kubeconfig> [--runs N] [--show] ["prompt"]
import {
  createProcessor, readKubeconfig, requireRoot, serviceUrl
} from './lib.mjs';

const args = process.argv.slice(2);
const kubeconfig = args.shift();
const runs = Number(args.includes('--runs') ? args.splice(args.indexOf('--runs'), 2)[1] : 1);
const show = args.includes('--show') && args.splice(args.indexOf('--show'), 1);
const prompt = args[0] || "What's unhealthy in this namespace?";

if (!kubeconfig) {
  console.error('Usage: node e2e.mjs <kubeconfig> [--runs N] [--show] ["prompt"]');
  process.exit(2);
}

const WebSocket = requireRoot('ws');
const { origin, token } = readKubeconfig(kubeconfig);
const url = `${ serviceUrl(origin, 'rancher-ai-agent').replace('https', 'wss') }/v1/ws/messages`;
// Agent frames that are not part of the answer text.
const NOT_TEXT = /^<\/?(think|mcp-response|processing|agent-metadata|ui-tools|mcp-doclink|chat-metadata)/;

function ask() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Cookie: `R_SESS=${ token }` } });
    let text = '';
    let inMessage = false;

    ws.on('message', (data) => {
      const frame = data.toString();

      if (frame.startsWith('<chat-metadata>')) {
        ws.send(JSON.stringify({ prompt, agent: 'a2ui', context: { cluster: 'local', namespace: 'a2ui-demo' } }));
      } else if (frame === '<message>') {
        inMessage = true;
      } else if (frame === '</message>') {
        ws.close();
        resolve(text);
      } else if (inMessage && !NOT_TEXT.test(frame)) {
        text += frame;
      }
    });
    ws.on('error', reject);
    setTimeout(() => reject(new Error('no answer after 240 s')), 240000);
  });
}

async function run(n) {
  const started = Date.now();
  const answer = await ask();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const blocks = [...answer.matchAll(/<a2ui\b[^>]*>([\s\S]*?)<\/a2ui>/gi)].map((m) => m[1]);
  const problems = [];
  const summary = [];

  if (answer.startsWith('<error>')) {
    problems.push(`agent error: ${ answer }`);
  } else if (!blocks.length) {
    problems.push('no <a2ui> block');
  }

  const processor = await createProcessor();

  blocks.forEach((block) => {
    let messages;

    try {
      messages = JSON.parse(block);
    } catch (err) {
      problems.push(`invalid JSON: ${ err.message }`);

      return;
    }

    messages = Array.isArray(messages) ? messages : [messages];
    const components = messages.flatMap((m) => m.updateComponents?.components || []);

    summary.push(`components: ${ components.map((c) => c.component).join(', ') }`);
    summary.push(`buttons: ${ components.filter((c) => c.component === 'Button').map((c) => c.action?.event?.name).join(', ') || 'none' }`);
    processor.processMessagesWithErrors(messages).forEach(({ error }) => {
      const id = error.message.match(/\(([A-Za-z0-9_]+)\)/)?.[1];
      const bad = components.find((c) => c.id === id);

      problems.push(`${ error.code }: ${ error.message }${ bad ? `\n    component: ${ JSON.stringify(bad) }` : '' }`);
    });
  });

  console.log(`run ${ n }: ${ problems.length ? 'FAIL' : 'PASS' } in ${ seconds } s`);
  [...summary, ...problems].forEach((line) => console.log(`  ${ line }`));
  if (show) {
    console.log(answer);
  }

  return !problems.length;
}

let passed = 0;

for (let n = 1; n <= runs; n++) {
  passed += (await run(n)) ? 1 : 0;
}

console.log(`${ passed } of ${ runs } passed`);
process.exit(passed === runs ? 0 : 1);
