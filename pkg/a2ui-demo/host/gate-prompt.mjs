// Prompt text for the browser-handled write actions in gate-actions.json, shared by the demo
// relay (server/relay.mjs) and the rancher-ai-agent prompt (agent/apply-agent.mjs), so an action
// is described once for both hosts.
import { readFileSync } from 'node:fs';

const ACTIONS = JSON.parse(readFileSync(new URL('./gate-actions.json', import.meta.url), 'utf8'));

export const GATE_ACTION_NAMES = ACTIONS.map((action) => action.name);

/** One action per Markdown subsection: what Dashboard does, its context fields and rules. */
export function formatActions(actions) {
  return actions.map(({
    name, summary, context, rules
  }) => [
    `### ${ name }`,
    summary,
    `A Button's action: {"event": {"name": "${ name }", "context": {${ Object.keys(context).map((key) => `"${ key }": …`).join(', ') }}}}, where:`,
    ...Object.entries(context).map(([key, value]) => `* "${ key }": ${ value }`),
    ...rules.map((rule) => `* ${ rule }`),
  ].join('\n'));
}

/** A Markdown section describing each gate action: what Dashboard does, its context and rules. */
export function gateActionsPrompt() {
  const actions = formatActions(ACTIONS);

  return [
    '## Dashboard actions',
    `Buttons with these action names never reach you: Dashboard handles them in the browser with the user's own permissions. They are the only way to change the cluster. Every other action comes back to you as the next user turn.`,
    ...actions,
  ].join('\n\n');
}
