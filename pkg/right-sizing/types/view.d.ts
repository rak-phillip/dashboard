// The type-check config doesn't resolve JSON modules.
declare module '*/view.json' {
  const view: { title: string; messages: unknown[] } & Record<string, unknown>;
  export default view;
}
