/* eslint-disable no-console */
// Usage: node validate-fixture.mjs <path to an installed @a2ui/web_core> <fixture.json> [catalog.json ...]
// Extra catalog documents are loaded with Catalog.fromJson alongside the Basic Catalog.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [wcDir, fixturePath, ...catalogPaths] = process.argv.slice(2);
const core = await import(pathToFileURL(`${ wcDir }/src/v1_0/index.js`));
const {
  MessageProcessor, basicCatalog, NodeResolver, peekValue, Catalog
} = core;
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const actions = [];
const extraCatalogs = catalogPaths.map((path) => Catalog.fromJson(JSON.parse(readFileSync(path, 'utf8')), '1.0'));
const proc = new MessageProcessor([basicCatalog, ...extraCatalogs], (a) => actions.push(a));
let total = 0;

const show = (v) => {
  try {
    return peekValue(v);
  } catch {
    return v;
  }
};

function find(node, id) {
  if ((node.componentId ?? node.id) === id) return node;
  const props = show(node.props) ?? {};

  for (const k of ['child', 'children']) {
    let v = show(props[k]);

    v = Array.isArray(v) ? v : v ? [v] : [];
    for (const c of v) {
      const n = c && typeof c === 'object' ? (show(c.node) ?? show(c)) : null; const f = n && find(n, id);

      if (f) return f;
    }
  }
}

let surface;
let resolver;
let fired = false;

for (const step of fixture.steps) {
  const errs = proc.processMessagesWithErrors(step.messages);

  total += errs.length;
  console.log(`${ step.label }: ${ errs.length ? JSON.stringify(errs, null, 1) : 'ok' }`);
  surface = surface ?? proc.getSurfaces().get('checkout-diagnosis');
  resolver = resolver ?? new NodeResolver(surface, surface.defaultCatalog);
  const btn = !fired && find(peekValue(resolver.rootNode), 'review_button');

  if (btn) {
    fired = true;
    const action = show(btn.props).action;

    await (typeof action === 'function' ? action() : action?.dispatch?.());
    console.log(`  review_button emitted: ${ JSON.stringify(actions.at(-1)) }`);
  }
}
const root = peekValue(resolver.rootNode);

console.log('root node keys:', Object.keys(root));

function walk(node, depth = 0) {
  const props = show(node.props) ?? {};
  const text = props.text !== undefined ? JSON.stringify(show(props.text)) : '';
  const value = props.value !== undefined ? ` value=${ JSON.stringify(show(props.value)?.value ?? show(props.value)) }` : '';

  console.log(`${ '  '.repeat(depth) }${ node.type ?? node.impl?.name } #${ node.componentId ?? node.id } ${ text }${ value }`);
  const kids = [];

  for (const k of ['child', 'children']) {
    const v = show(props[k]);

    if (Array.isArray(v)) kids.push(...v); else if (v) kids.push(v);
  }
  for (const c of kids) if (c && typeof c === 'object') walk(show(c.node) ?? show(c), depth + 1);

  return props;
}
walk(root);
if (!fired) {
  console.log('review_button never appeared');
  total++;
}
console.log('total errors:', total);
resolver.dispose();
