# A2UI gap log (reference)

Running list of what helped and what got in the way while rendering A2UI with Vue and Rancher
components. Two outcomes depend on it: a working prototype, and a concrete plan for moving
Rancher Components (`@rancher/components`, `pkg/rancher-components`) forward. That plan has two
threads: one source of styling (every button is RcButton, so styles don't drift across Dashboard
and the extensions the team owns), and standalone Components (no reliance on shell, the Vuex
store, Dashboard i18n, global directives or global CSS).

Each entry records the need, what we did, a proposed change, and the owning layer:
**components** (Rancher Components), **platform** (Dashboard build, test and extension
tooling), **adapter**, **catalog**, or **upstream** (A2UI / web_core). The **Fit** column says
whether the existing piece worked as is (fit), worked with a workaround (partial), or blocked us
(gap). Tidied on day 5.

## Rancher Components

| # | Need | Fit | What we did | Proposed change | Found |
|---|---|---|---|---|---|
| C1 | A2UI `Divider` (`axis`) | fit | `rancher-catalog/Divider.vue` renders `RcSeparator` with `axis` → `orientation`. Its `decorative` default (`role="none"`) suits a visual divider. Standalone on every count | Keep as the reference example for catalog mappings | 2026-11-30 |
| C2 | Use Rancher Components outside Dashboard (renderer example app, community adopters) | partial | Not attempted yet. `@rancher/components` 0.3.0-alpha.5 has CodeMirror, Lezer and the Vim keymap as hard `dependencies`, so installing it for one separator pulls the editor stack | Move editor dependencies behind a subpath export or optional peer dependencies; recheck the published package's exports and types | 2026-11-30 |
| C3 | Library usage is only enforced inside this repository | partial | `local-rules/no-hr-element` rejected `<hr>` in our code and pointed to `RcSeparator`. Good signal, but it only exists in Dashboard's own ESLint config; extensions use `shell/eslint.config.base.mjs` without local rules | Ship the "use the Rc component" rules in the base config extensions consume | 2026-11-30 |
| C4 | Patch preview: show the real diff before an app-owned change | partial | Rancher Components has no diff component. Used shell's `FileDiff` (`@shell/components/FileDiff.vue`). It takes plain `orig`/`neu` strings and has no store, but it lives in shell and depends on `diff`, `diff2html` and diff2html's global CSS. shell's `YamlEditor` diff mode is worse: it reads the `DIFF` user pref from the store. In the dark theme the hunk header is nearly invisible and the removed line is light text on mustard; diff2html's light-theme colors are only partly overridden (Phillip's screenshot, 2026-11-30) | Promote `FileDiff` to an `RcDiff` in Components (plain-string props, unified/split as a prop rather than a store pref, theme tokens); consider `@codemirror/merge` to reuse RcCodeMirror | 2026-11-30 |
| C5 | Confirmation dialog owned by the page | fit | `RcModal` driven by a local `show` ref, with the `primary-action` slot holding an RcButton. The stateless design fits app-owned confirmation well. No `promptModal`/store round trip is needed, which would add coupling | Keep as the pattern for generated-UI confirmations. Its `useI18n(useStore())` and `focusTrap` imports are in the audit below | 2026-11-30 |
| C6 | Info and error notices in the review | fit | `Banner` with `color="info"`/`"error"` and plain `label` strings works inside Dashboard. It relies on Dashboard's global `t` and `v-clean-html` (audit below) | — | 2026-11-30 |
| C7 | A2UI `Button` | fit | `rancher-catalog/Button.vue` renders `RcButton`: `primary` → `primary`, `default` → `secondary`, `borderless` → `link`; disabled when core reports `isValid === false`; the child node renders in the default slot. Standalone on every count | — | 2026-11-30 |
| C8 | A2UI `Card` (a generic container with one child) | partial | Used `RcSection` (`type="secondary"`, `background="secondary"`, `mode="no-header"`, not expandable). `type="primary"` first: it uses the page background with no border, so cards disappeared into the page in both themes. The legacy `Card` doesn't fit: it always renders a title row and an `RcSeparator`, defaults to an action row with a bare `<button class="btn role-primary">` (not RcButton, so drift inside Components itself), and hard-codes `id="focus-trap-card-container-element"`, which duplicates when more than one card is on a page | Retire or rework `Card`: slots only, no default bare button, no fixed id. Consider an `RcSurface`/`RcPanel` container that is just padding, border and background | 2026-11-30 |
| C9 | Semantic section headings in agent text | gap | `RcHeading` deliberately renders a `div` (size only, no outline level). Agent headings such as `## Why checkout isn't ready` are real sections, so the Text component renders native `h2`–`h6` and relies on Dashboard's global heading styles | Add a semantic option (`level` alongside `size`) or an `RcTitle`, so Components owns heading styles instead of global CSS | 2026-11-30 |
| C10 | A2UI `TextField` | partial | `rancher-catalog/TextField.vue` renders `LabeledInput` (`shortText`/`number`/`obscured`/`longText` → `text`/`number`/`password`/`multiline`); core's validation errors become `rules`. LabeledInput forwards fallthrough attributes to its `<input>`, which puts `@accessibility` ARIA in the right place. The base input bundles cron-specific behavior (`cronstrue`, `cron-validator`) and lodash `debounce` | Split cron hints into an `RcCronInput`, keeping the base input small | 2026-11-30 |
| C11 | Layout (`Row`, `Column`, `List` with `justify`/`align`) | gap | No Components layout primitive takes alignment. `RcContentGroup` is a fixed 16px column only. Kept the neutral flexbox Row/Column/List | An `RcStack` (direction, gap token, align, justify) would cover A2UI layout and much of Dashboard's ad hoc flex CSS | 2026-11-30 |
| C12 | Components that sit cleanly in a layout container | partial | `Banner` carries `margin: 15px 0`, which stacks with RcModal's 24px section gap (two banners ended up about 54px apart). Reset with a scoped class on Banner's root element | Components shouldn't set outer margins; containers own spacing | 2026-11-30 |
| C13 | Tabular agent data (pods, events) | gap | Components has no table or data list. Dashboard's `SortableTable` lives in shell and uses the store directly (4 `$store`/`mapGetters` references in `index.vue` alone, plus mixins), so it was not wrapped. Pods and events render as neutral `List` + `Row`, which loses column alignment and table semantics | A presentational `RcTable` (columns and rows as props, sorting optional, no store) under SortableTable, so SortableTable becomes the store-aware wrapper | 2026-11-30 |

### Standalone audit: what Rancher Components still takes from Dashboard

Goal: `@rancher/components` usable with no `@shell`, Vuex store, Dashboard i18n, global directives or global CSS.
Snapshot of `pkg/rancher-components/src/components` at `b985de7e01`, tests excluded.
17 files import `@shell` or `vuex`. **Clean on imports, i18n and directives:** RcButton, RcSeparator, RcHeading, RcIcon.
(Corrected 2026-11-30: an earlier version listed Banner, Checkbox, LabeledInput and RadioGroup under `useI18n`, and RcCodeMirror as clean. Both were wrong; see below.)

| Dependency | Used by | Behavior outside Dashboard | Proposed store-free abstraction |
|---|---|---|---|
| `useI18n(useStore())` (`@shell/composables/useI18n`) | Accordion, RcModalDialog, RcDrawer, RcDrawerFooter, RcItemCard | **Throws in setup** (`shell/composables/useI18n.ts:31`) when no Vuex store is injected. Each call also overwrites one module-level store variable | Components-owned `provideRcI18n(t)` / `useRcI18n()` with built-in English fallbacks, provided once by Dashboard |
| Dashboard's global `t` (Options API, from the shell i18n plugin) | Banner, LabeledInput, LabeledTooltip, RadioGroup, RcIconTooltip, RcSection | Fails when the code path calls it: `_ctx.t is not a function` (verified for Banner with `closable`) | The same `useRcI18n()` |
| Global directives `v-clean-tooltip` (10 uses) and `v-clean-html` (3) | Banner, LabeledInput, RadioButton, RadioGroup, RcCodeMirror, RcIconTooltip, RcItemCard, RcSection, RcSectionBadges | Unresolved directive: no tooltip, and no sanitized HTML | Register the directives from Components (or import them locally per component) |
| `generateRandomAlphaString` (`@shell/utils/string`) | 5 files | Imports shell | Vue 3.5 `useId()` |
| `focusTrap` composables (`@shell/composables/focusTrap`) | RcModalDialog | Imports shell | Move into Components or use `<dialog>` |
| `_EDIT` / `_VIEW` (`@shell/config/query-params`) | 4 form components | Imports shell | Components `FormMode` type |
| `useLabeledFormElement`, `useCompactInput`, `useVeeValidateField` | Form controls | Imports shell | Move into Components; vee-validate behind an optional adapter |
| `useInSummary` (`@shell/components/TableOfContents`) | RcSection, Accordion | Imports shell; already a no-op without a provider | Move the composable; nothing else changes |
| `LabeledSelect`, `ActionMenuShell`, `LazyImage`, `IconOrSvg` (`@shell/components/*`) | StringList, RcItemCard, RcDropdown… | Imports shell components | Components equivalents or slots; the hardest coupling |
| Small utilities (`escapeHtml`, `nlToBr`, array helpers, `stringify`, tooltip type) | Banner, StringList, RcIconTooltip | Imports shell | Copy into Components `utils/` |

Why unit tests don't show any of this: `jest.setup.js` mocks `@shell/composables/useI18n` globally (lines 82–87) and sets `config.global.mocks.t`, so no Components test runs the real i18n path (see P7).

Consequence for A2UI: inside Dashboard the Rancher catalog uses RcButton, RcSeparator, RcSection and LabeledInput, and the demo uses RcModal and Banner. A renderer example outside Dashboard can use only RcButton and RcSeparator from that set until the i18n provider and directive registration exist.

## Dashboard platform

| # | Need | Fit | What we did | Proposed change | Found |
|---|---|---|---|---|---|
| P1 | Type-check imports of modern ESM packages that use subpath `exports` | gap | Dashboard's TypeScript uses `moduleResolution: node`, which ignores `exports`. webpack and Jest resolved `@a2ui/web_core/<subpath>`; TypeScript did not (28 errors). Added an ambient shim, `types/a2ui-web-core.d.ts` | Move to `moduleResolution: bundler`; the Vite migration (#19667) is a natural point. Any extension adopting a modern package hits this | 2026-11-30 |
| P2 | Unit-test code that imports ESM-only packages | partial | Added `@a2ui`, `@preact/signals-core` and the Lit packages to the `transformIgnorePatterns` allowlist in `jest.config.js` | Same root cause as P1. Extension authors can't change the root Jest config; document the pattern or move to native ESM | 2026-11-30 |
| P3 | An in-progress `pkg/` folder | gap | `yarn dev` `require`s `pkg/<name>/package.json` for every folder, so a folder holding only fixtures crashes the dev server | Skip folders without `package.json` (or without a `rancher` field) instead of throwing | 2026-11-30 |
| P4 | Know what an extension bundle contains | partial | The build's source map shows `vuex` (from `useStore`) inside our lazy chunk and about 670 KB of `lodash` source in the main chunk (from shell imports); `vue` is external. Not yet checked whether the bundled `vuex` causes problems | Check `shell/pkg/vue.config.js` externals for `vuex` and lodash; publish a bundle report for extension authors | 2026-11-30 |
| P5 | Translated text with interpolated values in `{{ }}` | gap | `t()` from `useI18n` HTML-escapes its output by default (it's meant for `v-clean-html`), and Vue escapes again, so the demo showed `Waiting for &quot;review_patch&quot;`. Now passes `raw = true` | Make the composable return plain text by default and escape only at HTML sinks; at least document the third argument | 2026-11-30 |
| P6 | A component that isn't an Rc component looks right inside Dashboard | gap | Dashboard's global stylesheet styles every bare `button` (`color: var(--lightest)`, 40px height, padding in `global/_button.scss`). The neutral Basic Button kept the browser's light-gray background with white text, so it read as disabled. Set every property on `.a2ui-button` so the neutral catalog renders. That local CSS is exactly the drift RcButton exists to stop, so inside Dashboard the A2UI `Button` maps to RcButton (C7) | Scope global element styles to classes (`.btn`) or to RcButton. Every button in Dashboard and owned extensions goes through RcButton, so styles stay aligned across domains | 2026-11-30 |
| P7 | Unit tests that would catch Components depending on Dashboard | gap | `jest.setup.js` mocks `useI18n` for every test and mocks the global `t`, so Components tests pass even though those components throw or fail outside Dashboard. Found when a probe mounted Accordion and RcModal without a store and they still rendered | Give `pkg/rancher-components` its own Jest setup without Dashboard mocks, and add a "mounts with no store, no global `t`, no directives" test per component as the standalone gate | 2026-11-30 |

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
| A8 | Where `@accessibility` ARIA and `data-a2ui-id` land | partial | `A2uiNode` passes them as fallthrough attributes. RcButton and RcSection put them on their root; LabeledInput puts them on its `<input>`. Right for each component, but the adapter can't promise "on the root" | Document per catalog component where fallthrough attributes land; test ARIA placement per mapping | adapter |
