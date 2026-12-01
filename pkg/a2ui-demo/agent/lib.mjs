// Shared helpers for the A2UI agent scripts. Dependencies come from the dashboard's root node_modules.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_MODULES = path.resolve(HERE, '../../../node_modules');
const WEB_CORE = path.join(ROOT_MODULES, '@a2ui/web_core');

export const DASHBOARD_CATALOG = path.resolve(HERE, '../rancher-catalog/dashboard-catalog.json');
export const PROMPT = path.join(HERE, 'prompt.md');
export const BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
export const AGENT_NAMESPACE = 'cattle-ai-agent-system';

export const requireRoot = createRequire(path.join(ROOT_MODULES, 'noop.js'));

/** Rancher server origin and token from a kubeconfig downloaded from the Rancher UI. */
export function readKubeconfig(kubeconfigPath) {
  const text = readFileSync(kubeconfigPath, 'utf8');
  const server = text.match(/server: "?([^"\n]+)"?/)?.[1];
  const token = text.match(/token: "?([^"\n]+)"?/)?.[1];

  if (!server || !token) {
    throw new Error(`${ kubeconfigPath } has no server or token`);
  }

  return { origin: new URL(server).origin, token };
}

/** URL of a service in the agent namespace through Rancher's Kubernetes proxy. */
export function serviceUrl(origin, name) {
  return `${ origin }/api/v1/namespaces/${ AGENT_NAMESPACE }/services/http:${ name }:80/proxy`;
}

/** A web_core MessageProcessor with the catalogs Liz renders: Basic plus the Dashboard catalog. */
export async function createProcessor() {
  const load = (sub) => import(pathToFileURL(path.join(WEB_CORE, sub)).href);
  const { Catalog } = await load('src/catalog/index.js');
  const basic = await load('src/catalogs/basic/v1/index.js');
  const { MessageProcessor } = await load('src/processing/index.js');

  const basicCatalog = new Catalog(
    BASIC_CATALOG_ID,
    '1.0',
    [basic.TextApi, basic.RowApi, basic.ColumnApi, basic.ListApi, basic.CardApi, basic.DividerApi, basic.ButtonApi, basic.TextFieldApi, basic.TabsApi, basic.ChoicePickerApi],
    basic.BASIC_FUNCTIONS,
    { themeSchema: basic.BasicCatalogThemeSchema }
  );
  const dashboardCatalog = Catalog.fromJson(JSON.parse(readFileSync(DASHBOARD_CATALOG, 'utf8')), '1.0');

  return new MessageProcessor([basicCatalog, dashboardCatalog], () => {});
}

/** What the client renders, as the demo page sends it to the relay. */
export async function clientCapabilities() {
  return (await createProcessor()).getClientCapabilities({ version: '1.0', includeInlineCatalogs: true });
}
