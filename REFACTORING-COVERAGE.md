# Behaviour coverage before the file-splitting refactor

The audit was completed before extracting application modules. Thirty additional
behaviour tests were written against the original implementation, taking the
suite from 189 to 219 tests. Those assertions are retained through the refactor.

## Existing coverage retained

| Area | Scenarios | Tests |
| --- | --- | --- |
| Group and project structure | Nested groups, cycles, promotion on deletion, parent placement, fold-all keys | `group-tree`, `fold-all`, `sidebar-model` |
| Inputs and menus | IME composition, blur/Return handling, inline rename/reset/errors, group/parent search and Back | `name-input`, `inline-rename`, `workspace-actions` |
| Project rows | Empty-project creation, hidden/background workspace counts, icons, icon revisions | `empty-project-chat`, `project-icon`, `icon-revisions` |
| Group and host rows | Folded urgency, active fill, refresh action versus folding | `folded-status`, `provider-refresh` |
| Relationships | Root/child visibility, deep chains/cycles, multiple roots, ordering, host-qualified identity | `relationships`, `sidebar-projects`, `sidebar-relations`, `relationship-chains`, `relationship-display` |
| Rail rendering | Family colours, active/dimmed rendering, lane geometry, bridges, halos, pinned/narrow row clearance | `rail-rendering`, `sidebar-relations` |
| Rail lifecycle | Batched measurement, stable layout, minimal scroll/focus, hidden gutter and remount | `rail-hook`, `relationship-display` |
| Sidebar mutations | Atomic deletion/decoration cleanup, conflicts and concurrent edits, offline group deletion confirmation | `configuration-safety`, `save-and-text`, `sync` |
| Navigation and creation | Keyboard navigation, reveal/unfold, first-workspace arrival, native Add project and new chat | `sidebar-keyboard`, `sidebar-projects`, `reveal-active-workspace`, `add-project-flow`, `workspace-actions` |
| Cross-device titles and offline data | Latest activity, completed tasks, host isolation, reconnect/remount/deletion | `chat-title`, `navigation-cache` |

Test names in this table refer to `test/<name>.test.cjs`.

## Gaps filled before moving application code

### `test/translations.test.cjs`

- All three locales retain the same logical translation keys (normalizing plural
  suffixes), and messages resolve with interpolation and English pluralization.
- App locale detection, explicit language selection and rerender updates.

### `test/workspace-row.test.cjs`

- Title/branch/chat selection and fallbacks in the actual workspace row.
- Compact project prefix, selected state, decoration colour and diff display.
- Workspace/menu actions and relation navigation/hover delegation.
- Hover controls remain mounted and are visible in compact layouts.
- Relative age refresh and cleanup on unmount.
- Compact project sorting/filtering and nested-child visibility when folded.
- Host-specific label colours and labels missing from the catalog.

### `test/workspace-menu.test.cjs`

- Pin/unpin, pending controls, success and retry after failure.
- Read/unread host-qualified RPC and an unhandled-host response.
- Worktree archive confirmation, pending state, success and failure.
- Copying the workspace path and branch.
- Label catalog/assigned-name deduplication, toggling, normalized additions,
  catalog refresh and error recovery.

### `test/project-dialogs.test.cjs`

- Project removal counts hidden/pinned workspaces, excludes archiving/foreign
  workspaces, warns about worktrees and submits the exact workspace keys.
- Busy removal blocks dismissal; cancel works when idle.
- Project menu dispatches creation, settings, decoration, copy and removal actions.

### `test/rail-measurement.test.cjs`

- Native fallback from `measureLayout` to window-relative coordinates.
- A late measurement cannot overwrite a more recent layout.
- A late reveal after unmount cannot scroll.
- Overlapping families respect the three-lane cap, while disjoint spans reuse lanes.

### `test/sidebar-flows.test.cjs`

- Loading/error/invalid state rendering and reload/reset actions.
- Toolbar fold persistence and project/relation mode switching with scroll reset.
- Moving projects through the rendered group chooser and moving groups to root.
- Missing-parent cleanup requires owning-daemon confirmation; failed or foreign
  verification preserves links, with retry after a failure.
- Real drag responders drive project ghost/target rendering, scroll locking and
  a committed group move; cancelling a group drag removes overlays without saving.

## Test boundaries

Tests execute the current TypeScript components and their internal dependencies.
Paseo services, React Native host primitives and native measurements are supplied
by fixtures; sidebar configuration-flow tests substitute the settings source,
while conflict/persistence behaviour is exercised by the existing safety tests.

This is a behaviour audit, not a claim of 100% line or branch coverage. Actual
browser/native layout, touch delivery and IME platform behaviour still require
manual checks after extraction. Keep the existing scenarios and these new tests
passing while updating module paths and VM loaders during the refactor.
