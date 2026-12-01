/* eslint-disable no-console */
// Send prompts to the a2ui agent, collect each streamed answer and validate its <a2ui> block
// with web_core against the catalogs Liz renders. With --repair, a rejected answer is sent back
// once in the same chat, as rancher-ai-ui does. Exits non-zero if any run ends invalid.
// --force-repair sends a repair request with a sample error even after a valid answer.
// Usage: node e2e.mjs <kubeconfig> [--runs N] [--repair | --force-repair] [--show] ["prompt"]
import {
  createProcessor, readKubeconfig, requireRoot, serviceUrl
} from './lib.mjs';

const USAGE = 'Usage: node e2e.mjs <kubeconfig> [--runs N] [--repair | --force-repair] [--show] ["prompt"]';
const args = process.argv.slice(2);
const kubeconfig = args.shift();
const flag = (name) => args.includes(name) && !!args.splice(args.indexOf(name), 1);
const runs = Number(args.includes('--runs') ? args.splice(args.indexOf('--runs'), 2)[1] : 1);
const forceRepair = flag('--force-repair');
const repair = flag('--repair') || forceRepair;
const show = flag('--show');
const prompt = args[0] || "What's unhealthy in this namespace?";

if (!kubeconfig) {
  console.error(USAGE);
  process.exit(2);
}

const WebSocket = requireRoot('ws');
const { origin, token } = readKubeconfig(kubeconfig);
const url = `${ serviceUrl(origin, 'rancher-ai-agent').replace('https', 'wss') }/v1/ws/messages`;
// Agent frames that are not part of the answer text.
const NOT_TEXT = /^<\/?(think|mcp-response|processing|agent-metadata|ui-tools|mcp-doclink|chat-metadata)/;

// Keep in step with repairPrompt in rancher-ai-ui (components/a2ui/repair.ts).
const repairPrompt = (errors) => `<a2ui-errors>${ JSON.stringify(errors) }</a2ui-errors>\nThe renderer rejected your last <a2ui> block with the errors above. Answer again with one short sentence and one corrected <a2ui> block: a new surfaceId, a createSurface message with the catalogId, then the components.`;

/** One chat with the agent: `ask` sends a prompt and resolves with the answer text. */
function openChat() {
  return new Promise((resolveChat, rejectChat) => {
    const ws = new WebSocket(url, { headers: { Cookie: `R_SESS=${ token }` } });
    let pending;
    let text = '';
    let inMessage = false;

    const ask = (value) => new Promise((resolve, reject) => {
      text = '';
      pending = { resolve, reject };
      ws.send(JSON.stringify({ prompt: value, agent: 'a2ui', context: { cluster: 'local', namespace: 'a2ui-demo' } }));
      setTimeout(() => reject(new Error('no answer after 240 s')), 240000);
    });

    ws.on('message', (data) => {
      const frame = data.toString();

      if (frame.startsWith('<chat-metadata>')) {
        resolveChat({ ask, close: () => ws.close() });
      } else if (frame === '<message>') {
        inMessage = true;
      } else if (frame === '</message>') {
        inMessage = false;
        pending?.resolve(text);
      } else if (inMessage && !NOT_TEXT.test(frame)) {
        text += frame;
      }
    });
    ws.on('error', (err) => {
      rejectChat(err);
      pending?.reject(err);
    });
  });
}

/** Validates one answer; returns the problems found and a short summary. */
async function check(answer) {
  const blocks = [...answer.matchAll(/<a2ui\b[^>]*>([\s\S]*?)<\/a2ui>/gi)].map((m) => m[1]);
  const problems = [];
  const errors = [];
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
      errors.push({ code: 'INVALID_JSON', message: err.message });

      return;
    }

    messages = Array.isArray(messages) ? messages : [messages];
    const components = messages.flatMap((m) => m.updateComponents?.components || []);

    summary.push(`components: ${ components.map((c) => c.component).join(', ') }`);
    summary.push(`buttons: ${ components.filter((c) => c.component === 'Button').map((c) => c.action?.event?.name).join(', ') || 'none' }`);
    processor.processMessagesWithErrors(messages).forEach(({ error }) => {
      const id = error.message.match(/\(([A-Za-z0-9_]+)\)/)?.[1];
      const bad = components.find((c) => c.id === id);

      errors.push({
        code: error.code, message: error.message, surfaceId: error.surfaceId, path: error.path
      });
      problems.push(`${ error.code }: ${ error.message }${ bad ? `\n    component: ${ JSON.stringify(bad) }` : '' }`);
    });
  });

  return { problems, errors, summary };
}

async function timed(chat, value) {
  const started = Date.now();
  const answer = await chat.ask(value);

  return { answer, seconds: ((Date.now() - started) / 1000).toFixed(1) };
}

function report(label, seconds, { problems, summary }, answer) {
  console.log(`${ label }: ${ problems.length ? 'FAIL' : 'PASS' } in ${ seconds } s`);
  [...summary, ...problems].forEach((line) => console.log(`  ${ line }`));
  if (show) {
    console.log(answer);
  }
}

async function run(n) {
  const chat = await openChat();

  try {
    const first = await timed(chat, prompt);
    let result = await check(first.answer);

    report(`run ${ n }`, first.seconds, result, first.answer);

    // Only rejected surfaces are repaired; an agent error or a missing block is not.
    const errors = result.errors.length || !forceRepair ? result.errors : [{
      code: 'CATALOG_NOT_FOUND', message: "Component 'root' names no catalogId and surface 'answer_1' has no default catalogId.", surfaceId: 'answer_1'
    }];

    if (repair && errors.length) {
      const second = await timed(chat, repairPrompt(errors));

      result = await check(second.answer);
      report(`run ${ n } repair`, second.seconds, result, second.answer);
    }

    return !result.problems.length;
  } finally {
    chat.close();
  }
}

let passed = 0;

for (let n = 1; n <= runs; n++) {
  passed += (await run(n)) ? 1 : 0;
}

console.log(`${ passed } of ${ runs } passed${ repair ? ' (with repair)' : '' }`);
process.exit(passed === runs ? 0 : 1);
