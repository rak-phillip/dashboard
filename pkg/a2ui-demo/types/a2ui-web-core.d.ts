// Dashboard's TypeScript uses `moduleResolution: node`, which ignores package
// `exports`, so web_core's subpath imports need pointing at their declarations.
// webpack and Jest resolve the same subpaths through `exports` at runtime.
declare module '@a2ui/web_core/catalog' {
  export * from '@a2ui/web_core/src/catalog/index';
}
declare module '@a2ui/web_core/catalogs/basic/v1' {
  export * from '@a2ui/web_core/src/catalogs/basic/v1/index';
}
declare module '@a2ui/web_core/processing' {
  export * from '@a2ui/web_core/src/processing/index';
}
declare module '@a2ui/web_core/reactivity' {
  export * from '@a2ui/web_core/src/reactivity/index';
}
declare module '@a2ui/web_core/resolution' {
  export * from '@a2ui/web_core/src/resolution/index';
}
declare module '@a2ui/web_core/state' {
  export * from '@a2ui/web_core/src/state/index';
}

declare module '*/checkout-readiness.json' {
  const fixture: unknown;
  export default fixture;
}

declare module '*/dashboard-catalog.json' {
  const catalog: Record<string, unknown>;
  export default catalog;
}
