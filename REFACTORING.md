# File-size lint and refactoring plan

`npm run lint` checks JavaScript, CommonJS, ESM, TypeScript and TSX files with
ESLint's `max-lines` rule. The limit is **600 lines per file**, including blank
lines and comments. A final newline does not count as an extra line. Tests and
the lint configuration are checked too; dependencies are excluded.

The rule reports errors. The files below have no exemptions or increased limits:
lint will fail until they are split. GitHub Actions remain disabled.

## Current violations

| File | Lines | Over limit |
| --- | ---: | ---: |
| `test/relationships.test.cjs` | 1286 | 686 |
| `client/view.tsx` | 1247 | 647 |
| `client/rows.tsx` | 1081 | 481 |
| `client/relationship-rail.tsx` | 839 | 239 |
| `client/dialogs.tsx` | 805 | 205 |
| `client/messages.ts` | 760 | 160 |
| `test/folded-status.test.cjs` | 620 | 20 |

Seven files exceed the limit: five application modules and two test modules.
`client/relationships.tsx` is below the limit at 511 lines.

## Refactoring order

Split by responsibility, keeping behaviour and public import paths stable where
practical. Aim for roughly 200–450 lines per module, leaving room below 600.
Do not compress formatting or remove tests to meet the limit.

### 1. Test infrastructure and test suites

- `test/relationships.test.cjs`: move the loader, `makeHarness`, reference helpers
  and shared fixtures into modules under `test/helpers/`. Reuse the existing
  `test/helpers/plugin.cjs` loader where compatible rather than duplicating it.
  Separate tests for sidebar layout/navigation, relationship ordering and
  visibility, rail rendering/measurement, and keyboard handling. The current
  helper/fixture section alone occupies roughly the first 477 lines.
- `test/folded-status.test.cjs`: separate pure model tests (nesting, placement,
  layout and time formatting) and running-spinner tests from folded-row rendering
  tests. Extract the rendering harness where needed.
- Keep test entry points named `*.test.cjs` so `npm test` discovers every suite.
- Update standalone VM loaders when implementation modules move: several tests
  currently resolve imports through explicit mock maps.

### 2. Translation resources

- Move the `en`, `ko` and `zh-CN` objects from `client/messages.ts` into separate
  locale modules under `client/locales/` (currently about 245–259 lines each).
- Keep `RESOURCES`, `Language` and `messages` exported from `client/messages.ts`.

### 3. Dialogs

- Extract common menu/layout components from `client/dialogs.tsx`.
- Put project menus and project removal into a project-dialog module.
- Put workspace actions and label selection into separate workspace/label modules.
- Keep group deletion separate and retain a small facade for existing imports.

### 4. Rows

- Extract shared row styles, hover/actions and status components from
  `client/rows.tsx` without introducing circular dependencies.
- Separate group/host headers from workspace rows and project blocks.
- Keep metadata and relative-time components in a small shared module.
- Keep the existing exports available through a facade during migration.

### 5. Relationship rail

- Split `client/relationship-rail.tsx` into pure geometry/types and lane assignment,
  the measurement/focus/scroll hook, and rendering components.
- Preserve synchronous DOM measurement, native measurement, hidden-sidebar
  handling and the existing lane cache lifetime.
- Retain existing exports through a facade while migrating consumers and mocks.

### 6. Sidebar orchestration

`GroupsList` starts at line 354 and mixes state, mutations, effects and rendering.
Moving only the preceding presentation components would leave it over the limit.

- Extract toolbar, status, drag ghost and drop indicator presentation components.
- Extract the host/project layout and relationship-selection model into hooks.
- Extract configuration mutations, group/project actions and missing-parent
  verification into focused hooks, preserving their current conflict handling.
- Extract dialog dispatch and recursive group/project section rendering.
- Leave `client/view.tsx` responsible for providers and composing the sidebar.
- Avoid replacing one large component with a single equally large controller.

## Verification

For each step, run the affected suites and `npm run typecheck`. Before completing
the refactor, run `npm test`, `npm run typecheck` and `npm run lint`; all must pass.

Manually check nested/collapsed groups, drag and drop, keyboard reveal, project
and workspace menus, relationship rails, offline retention and cross-device chat
titles after the corresponding components move.
