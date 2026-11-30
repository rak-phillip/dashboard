# A2UI gap log (reference)

Running list of what helped and what got in the way while rendering A2UI with Vue and Rancher
components. Two outcomes depend on it: a working prototype, and a concrete plan for moving
Rancher Components (`@rancher/components`, `pkg/rancher-components`) forward.

Each entry records the need, what we did, a proposed change, and the owning layer:
**components** (Rancher Components), **platform** (Dashboard build, test and extension
tooling), **adapter**, **catalog**, or **upstream** (A2UI / web_core). The **Fit** column says
whether the existing piece worked as is (fit), worked with a workaround (partial), or blocked us
(gap). Tidied on day 5.

## Rancher Components

| # | Need | Fit | What we did | Proposed change | Found |
|---|---|---|---|---|---|
| C1 | A2UI `Divider` (`axis`) | fit | Not yet wired (day 2). `RcSeparator` maps directly: `axis` → `orientation`, and its `decorative` default (`role="none"`) suits a visual divider | Keep the mapping as the reference example for the Rancher catalog | 2026-11-30 |
| C2 | Use Rancher Components outside Dashboard (renderer example app, community adopters) | partial | Not attempted yet. `@rancher/components` 0.3.0-alpha.5 has CodeMirror, Lezer and the Vim keymap as hard `dependencies`, so installing it for one separator pulls the editor stack | Move editor dependencies behind a subpath export or optional peer dependencies; recheck the published package's exports and types | 2026-11-30 |
| C3 | Library usage is only enforced inside this repository | partial | `local-rules/no-hr-element` rejected `<hr>` in our code and pointed to `RcSeparator`. Good signal, but it only exists in Dashboard's own ESLint config; extensions use `shell/eslint.config.base.mjs` without local rules | Ship the "use the Rc component" rules in the base config extensions consume | 2026-11-30 |

| C4 | Patch preview: show the real diff before an app-owned change | partial | Rancher Components has no diff component. Used shell's `FileDiff` (`@shell/components/FileDiff.vue`). It takes plain `orig`/`neu` strings and has no store, but it lives in shell and depends on `diff`, `diff2html` and diff2html's global CSS. shell's `YamlEditor` diff mode is worse: it reads the `DIFF` user pref from the store. In the dark theme the hunk header is nearly invisible and the removed line is light text on mustard; diff2html's light-theme colors are only partly overridden (Phillip's screenshot, 2026-11-30) | Promote `FileDiff` to an `RcDiff` in Components (plain-string props, unified/split as a prop rather than a store pref); consider `@codemirror/merge` to reuse RcCodeMirror | 2026-11-30 |
| C5 | Confirmation dialog owned by the page | fit | `RcModal` driven by a local `show` ref, with the `primary-action` slot holding an RcButton. The stateless design fits app-owned confirmation well. No `promptModal`/store round trip is needed, which would add coupling | Keep as the pattern for generated-UI confirmations. Its `useI18n`/`focusTrap` imports are covered by the audit below | 2026-11-30 |
| C6 | Info and error notices in the review | fit | `Banner` with `color="info"`/`"error"` and plain `label` strings works. It still imports `useI18n` and `nlToBr`/`escapeHtml` from shell (audit below) | — | 2026-11-30 |

### Standalone audit: what Rancher Components still takes from Dashboard

Goal: `@rancher/components` usable with no `@shell`, Vuex store, Dashboard i18n or global CSS.
Snapshot of `pkg/rancher-components/src/components` on 2026-11-30 (`b985de7e01`); tests excluded.
17 files import `@shell` or `vuex`. **Clean:** RcButton, RcSeparator, RcHeading, RcIcon, RcCodeMirror.

| Dependency (import) | Used by | What it really needs | Proposed store-free abstraction |
|---|---|---|---|
| `useI18n` (`@shell/composables/useI18n`) plus `useStore` from `vuex` | Accordion, Banner, Checkbox, LabeledInput, RadioGroup, RcModalDialog, RcDrawer(+Footer), RcItemCard | A `t(key)` function. The store is only the i18n provider | Components-owned `provideRcI18n(t)` / `useRcI18n()` with built-in English fallbacks; Dashboard provides its `t` once at app setup. Removes most `vuex` imports in one change |
| `generateRandomAlphaString` (`@shell/utils/string`) | 5 files (ids for ARIA wiring) | Unique ids | Vue 3.5 `useId()` |
| `focusTrap` composables (`@shell/composables/focusTrap`) | RcModalDialog | Focus trapping | Move into Components (or use the native `<dialog>` inert behavior) |
| `_EDIT` / `_VIEW` (`@shell/config/query-params`) | 4 form components | A `mode` string | A Components-owned `FormMode` type |
| `useLabeledFormElement`, `useCompactInput`, `useVeeValidateField` (`@shell/composables/*`) | LabeledInput and form controls | Label/compact/validation behavior | Move the composables into Components; keep vee-validate behind an optional adapter |
| `useInSummary` (`@shell/components/TableOfContents`) | RcSection and others | Page-layout context | Inject a context with a no-op default |
| `LabeledSelect`, `ActionMenuShell`, `LazyImage`, `IconOrSvg` (`@shell/components/*`) | StringList, RcItemCard, RcDropdown… | Shell components | Components equivalents or slots; this is the hardest coupling |
| `clean-tooltip` type, `escapeHtml`, `nlToBr`, array helpers, `error.stringify` (`@shell/utils`, `@shell/directives`) | Banner, StringList, RcIconTooltip | Small pure utilities | Copy into a Components `utils/` |

Consequence for A2UI: the demo can use RcModal, Banner and LabeledInput inside Dashboard today, but a renderer example outside Dashboard can't, until at least the i18n provider exists.

## Dashboard platform

| # | Need | Fit | What we did | Proposed change | Found |
|---|---|---|---|---|---|
| P1 | Type-check imports of modern ESM packages that use subpath `exports` | gap | Dashboard's TypeScript uses `moduleResolution: node`, which ignores `exports`. webpack and Jest resolved `@a2ui/web_core/<subpath>`; TypeScript did not (28 errors). Added an ambient shim, `types/a2ui-web-core.d.ts` | Move to `moduleResolution: bundler`; the Vite migration (#19667) is a natural point. Any extension adopting a modern package hits this | 2026-11-30 |
| P2 | Unit-test code that imports ESM-only packages | partial | Added `@a2ui`, `@preact/signals-core` and the Lit packages to the `transformIgnorePatterns` allowlist in `jest.config.js` | Same root cause as P1. Extension authors can't change the root Jest config; document the pattern or move to native ESM | 2026-11-30 |
| P3 | An in-progress `pkg/` folder | gap | `yarn dev` `require`s `pkg/<name>/package.json` for every folder, so a folder holding only fixtures crashes the dev server | Skip folders without `package.json` (or without a `rancher` field) instead of throwing | 2026-11-30 |
| P5 | Translated text with interpolated values in `{{ }}` | gap | `t()` from `useI18n` HTML-escapes its output by default (it's meant for `v-clean-html`), and Vue escapes again, so the demo showed `Waiting for &quot;review_patch&quot;`. Now passes `raw = true` | Make the composable return plain text by default and escape only at HTML sinks; at least document the third argument | 2026-11-30 |
| P6 | A component that isn't an Rc component looks right inside Dashboard | gap | Dashboard's global stylesheet styles every bare `button` (`color: var(--lightest)`, 40px height, padding in `global/_button.scss`). The neutral Basic Button kept the browser's light-gray background with white text, so it read as disabled. Set every property on `.a2ui-button` so the neutral catalog renders. That local CSS is exactly the drift RcButton exists to stop, so inside Dashboard the A2UI `Button` must map to RcButton (day 2) | Scope global element styles to classes (`.btn`) or to RcButton. Every button in Dashboard and owned extensions goes through RcButton, so styles stay aligned across domains | 2026-11-30 |
| P4 | Know what an extension bundle contains | partial | The build's source map shows `vuex` (from `useStore`) inside our lazy chunk and about 670 KB of `lodash` source in the main chunk (from shell imports); `vue` is external. Not yet checked whether the bundled `vuex` causes problems | Check `shell/pkg/vue.config.js` externals for `vuex` and lodash; publish a bundle report for extension authors | 2026-11-30 |

## Adapter, catalog and upstream

| # | Need | Fit | What we did | Proposed change | Owner |
|---|---|---|---|---|---|
| A1 | Optional boolean props must stay `undefined` when the agent omits them | gap | `withDefaults(..., { isValid: undefined })`. Vue casts an absent Boolean prop to `false`, which disabled every Button. Same trap as RcInput's undefined boolean defaults | Catalog-authoring rule. Check every Rc component we wrap for Boolean props whose absent value means "not set" | catalog |
| A2 | A Basic Catalog without Lit | partial | Built `new Catalog(id, '1.0', [TextApi, …], BASIC_FUNCTIONS)` from the exported schemas. The bundle then contains no Lit (verified). web_core plus zod 3 is a 455 KB min / 118 KB gzip lazy chunk | Ask upstream for a schema-only Basic Catalog export | upstream |
| A3 | `@accessibility.description` | partial | Mapped to `aria-description`, which has limited screen-reader support | Visually hidden description plus `aria-describedby` | adapter |
| A4 | Heading levels in agent text | partial | Markdown `#` is raised to `h2`, so the host page keeps `h1` | Host sets a base heading level per surface | adapter |
| A5 | Stable identity for template list items | gap | Template child ids are positional (a2ui#1745), so inserting an item remounts the items after it | Track a2ui#1745 | upstream |
| A6 | Catalog schemas built with our own zod | gap | Dropped: web_core uses `instanceof z.ZodType` against its own zod 3 copy. Custom components use `Catalog.fromJson` (JSON Schema) | Ask upstream to re-export `z` or accept JSON Schema everywhere | upstream |
| A7 | Unknown component types | fit | Reported (`UNKNOWN_COMPONENT_TYPE`) and shown as a visible note once referenced | — | — |
