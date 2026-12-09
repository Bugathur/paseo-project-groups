# File-size lint and completed module split

`npm run lint` checks JavaScript, CommonJS, ESM, TypeScript and TSX files with
ESLint's `max-lines` rule. The limit is **600 lines per file**, including blank
lines and comments. A final newline does not count as an extra line. Tests and
the lint configuration are checked too; dependencies are excluded.

There are no file-specific exemptions or increased limits. All source and test
files now meet the limit. GitHub Actions remain disabled.

## Baseline before the refactor

| File | Original lines | Result |
| --- | ---: | --- |
| `test/relationships.test.cjs` | 1286 | Separate sidebar, relationship, rail and keyboard suites; shared harness in `test/helpers/sidebar.cjs` |
| `client/view.tsx` | 1247 | Provider composition plus focused components in `client/sidebar/` |
| `client/rows.tsx` | 1081 | Public re-exports; implementations in `client/rows/` |
| `client/relationship-rail.tsx` | 839 | Public re-exports; implementations in `client/relationship-rail/` |
| `client/dialogs.tsx` | 805 | Public re-exports; implementations in `client/dialogs/` |
| `client/messages.ts` | 760 | Resource assembly; language objects in `client/locales/` |
| `test/folded-status.test.cjs` | 620 | Folded-row, pure model and spinner suites; shared rendering harness |

## Component boundaries

### Rows

`client/rows/` contains styles, hover/actions, shared status components, group
headers, section headers, project blocks, workspace rows and workspace metadata.

Project blocks retain workspace queries, compact rendering, nested children and
drag registration. Workspace rows retain title selection, tooltip and navigation
behaviour. Group headers retain their rename/IME state. Shared modules do not
import concrete rows, and internal imports do not go through the public facade.
The largest extracted row module is `project-block.tsx` at 237 lines.

### Relationship rail

`client/relationship-rail/` separates geometry/lane assignment, native and DOM
measurement, appearance, the measurement/navigation hook, individual rails and
the overlay container.

The hook retains its coordinated refs, frame cancellation, stale-result guards,
focus/reveal behaviour and module-lifetime lane cache. `RailItem` retains its
crossing/bridge calculations and matching JSX. The largest rail module is the
hook at 263 lines.

### Dialogs and translations

`client/dialogs/` contains shared menu components, project dialogs, the workspace
menu, workspace labels and group deletion. Existing public exports remain valid.
The largest dialog module is `project-dialogs.tsx` at 263 lines.

`client/locales/en.ts`, `ko.ts` and `zh-CN.ts` hold the language objects;
`client/messages.ts` retains `RESOURCES`, `Language` and `messages`.

### Sidebar

`client/view.tsx` composes the existing providers and the list component.
`client/sidebar/` separates the toolbar, drag overlay, status messages, project
tree, dialog dispatch/actions, keyboard navigation, missing-parent verification
and shared types/decoration cleanup.

`groups-list.tsx` coordinates configuration, layout, drag and relationships; it is
560 lines. Dialog actions stay with dialog dispatch, and keyboard reveal stays
with the keyboard component. No new monolithic controller hook was introduced.

### Tests

All original scenarios remain discoverable as `test/*.test.cjs`. Large suites
were split by responsibility and their fixtures/loaders moved into helpers.
Component-level VM mocks now resolve module identities independently of moved
relative import paths. The shared sidebar harness is 485 lines.

The behaviour audit and the additional tests written before extraction are
documented in [REFACTORING-COVERAGE.md](REFACTORING-COVERAGE.md).

## Verification

Run `npm test`, `npm run typecheck` and `npm run lint` before finishing changes.
The automated checks preserve behaviour assertions, not just module exports.
Actual browser/native layout and touch/IME delivery also need manual verification
when changes are approved for application in Paseo.
