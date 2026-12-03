// The type-check config doesn't resolve JSON modules.
declare module '*/view.json' {
  const view: { title: string; messages: unknown[] } & Record<string, unknown>;
  export default view;
}

declare module '*/a2ui-strings.json' {
  const strings: Record<string, unknown>;
  export default strings;
}
