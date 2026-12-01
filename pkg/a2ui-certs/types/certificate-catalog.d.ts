// The catalog is a JSON Schema document; the type-check config doesn't resolve JSON modules.
declare module '*/certificate-catalog.json' {
  const catalog: { catalogId: string } & Record<string, unknown>;
  export default catalog;
}
