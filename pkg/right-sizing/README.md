# Right-sizing

A view composed in Rancher Dashboard with A2UI Compose and exported as a UI extension. It shows as
its own tab on every Deployment's detail page, drawn live from the cluster with no model call.

- Exported: 2026-12-03T15:25:32.750Z
- Composed: 2026-12-03T15:24:59.030Z (Compose)

## Files

- `view.json`: the view as an A2UI document. Review and diff it like any other source file.
- `View.vue`: draws `view.json` with the A2UI runtime.
- `index.ts`: registers the view with Dashboard.
- `a2ui-strings.json`: the A2UI runtime's strings (see Limits).

## Build and run

1. Put this folder in a Dashboard checkout as `pkg/right-sizing`, next to `pkg/a2ui-demo`.
2. Run `yarn dev` to try it (restart it if it is already running: it reads pkg/ only at start), or `yarn build-pkg right-sizing` to build the package that a Helm
   chart repository serves to the extension catalog.

## Limits

- The A2UI runtime is bundled into this package (about 2 MB) because UI extensions can't share code
  at runtime yet.
- It carries a copy of the A2UI runtime's strings in `a2ui-strings.json`, so it runs without the A2UI Demo extension. The view fills in only strings Dashboard doesn't have, so when A2UI Demo is installed its own strings win. They aren't in l10n because Shell merges package translations with the last package winning.
