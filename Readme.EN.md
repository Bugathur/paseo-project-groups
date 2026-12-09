# Project groups for Paseo — Bugathur fork

**Documentation language:** [Русский](README.md) · English

A Paseo sidebar with project groups, nested groups, and a more compact workspace layout.

This is a fork of [topar12/paseo-project-groups](https://github.com/topar12/paseo-project-groups). The main additions are workspace titles from running chats, a group hierarchy, host sections, compact rows, and custom colors. This guide explains what differs from the original plugin and how to enable those features.

## What's new in this fork

| Feature | How to enable or use it |
| --- | --- |
| Workspace title from the last active chat | **Display → Title → Last active chat title** |
| Nested groups | Group **⋯** menu → **Create subgroup**, or drag a group into another group |
| Collapsible host sections inside groups | **Display → Settings… → Workspaces → Group projects by host** |
| Compact `project: workspace` rows | **Display → Settings… → Workspaces → Compact project/workspace rows** |
| Expanded palette and custom HEX colors | Open the color dialog for a group, project, or workspace |
| Workspace path tooltip | Hover over a workspace row; available automatically |
| Hidden empty **Ungrouped** sections | Automatic; sections reappear as drop targets while dragging a project |

The new title mode must be enabled manually. Host grouping and compact rows are enabled by default on a fresh installation and can be configured independently in **Appearance**. Previously saved choices are preserved. **Appearance** is the first settings tab and opens by default.

The menu names below refer to the English interface. The plugin itself supports English, Korean, and Simplified Chinese.

## Installation and updates

### Requirements

- Paseo **0.17.2 or later** on both the daemon and the app.
- Plugin support enabled.
- Git, Node.js, and npm for installation from source. The development SDK is pinned to `@getpaseo/plugin@0.17.2`.

### Install this fork

Run these commands on the host running the Paseo daemon:

```bash
git clone https://github.com/Bugathur/paseo-project-groups.git
cd paseo-project-groups
npm ci
npm run typecheck
npm test
paseo plugin install "$PWD" --id project-groups
paseo plugin reload project-groups
```

Then select **Settings → Sidebar → View → Project groups** in the app. Installing the plugin alone does not switch the sidebar automatically.

The sidebar's **Display** button opens quick settings. **Display → Settings…** opens the full **Appearance** page, where the new switches are in the **Workspaces** section.

### Switch from the original plugin

Install the fork from a local checkout using the command above, keeping the **`project-groups`** ID. Existing groups, colors, appearance settings, and folding state are associated with that ID. You do not need to uninstall the plugin before installing the fork: uninstalling deletes the saved groups.

If your daemon uses a non-default home directory or endpoint, specify it with `--home` or `--host`. The checkout directory must be on the daemon host and remain available for subsequent reloads. When using multiple daemons, install the fork on each relevant host with the same ID.

### Update a local installation

From this repository's directory on the daemon host:

```bash
git pull --ff-only
npm ci
npm run typecheck
npm test
paseo plugin reload project-groups
```

After making your own changes to an already installed checkout, also run `paseo plugin reload project-groups`.

## New features in detail

### Add a project directly to a group

On desktop/web, each group header, including nested and collapsed groups, has a **FolderPlus** button labeled **Add project to name**. It opens Paseo's standard **Add project** flow: host selection, directory search/browsing, GitHub cloning or a new directory, according to host/client capabilities.

The successful result is assigned to that group using its exact host and project ID, never by guessing from newly listed projects. Ancestor groups and the host section unfold. Existing projects move without duplication; cancellation clears the pending assignment, and deleted groups are not recreated. Paseo's subsequent workspace setup remains unchanged: cancelling the first workspace does not undo project membership.

The current SDK has no Add project action, so a desktop/web adapter activates the native sidebar action, including its overflow-menu variant. It does not replace the creation UI or rewrite the URL. This button is currently hidden on iOS/Android.

### Workspace titles from the last active chat

**Enable it:** **Display → Title → Last active chat title**. The same option is available under **Display → Settings… → Workspaces → Workspace title**.

The sidebar uses the visible chat with the most recent `lastActivityAt` from Paseo. Completed tasks count too: work started on an iPad is named on desktop without opening each chat, and vice versa.

Selection is per host-qualified workspace. Background agents and hidden same-workspace helpers do not take over the title; an agent in a separate child workspace can name that workspace. Renames update the label. Deleting the source selects the next most recent chat; no chats or an empty latest title fall back to the workspace name.

With parallel chats, the most recently active agent wins, including agent responses. Creation time and ID break equal activity timestamps consistently across devices.

Selection is computed from shared Paseo data rather than saved device preferences. Actual workspace and branch names are not changed, and **Display → Show → Branch** remains independent.

### Nested groups

**Use it:** open a group's **⋯** menu and select **Create subgroup**. Move an existing group with **Move group to…**, or return it to the root with **Move to top level**. Destination lists show the full group path.

Drag and drop also supports nesting:

- Drop in the middle of another group's header to make it a subgroup.
- Drop near the top or bottom edge of a header to reorder at that level.
- On a phone or tablet, long-press a name before dragging; a quick swipe scrolls the list.

A group cannot be nested inside itself or one of its descendants. Deleting a group promotes its subgroups one level and moves its projects to the parent group, or to **Ungrouped** if the deleted group was at the root. Projects and workspaces themselves are not deleted.

This is separate from the inherited sub-project feature: project nesting is still limited to one level.

### Host sections

**Enable it:** **Display → Settings… → Workspaces → Group projects by host**.

In **By project** mode, projects inside each group are divided into collapsible sections by host. Section headers stand out with a background, a semibold name, and a server icon. Collapsed sections can show an aggregate status and highlight the active workspace, according to the sidebar settings.

Dropping a project onto a host section assigns it to the containing group. It does not transfer the project between hosts or daemons. **By relation** mode continues to show the agent tree.

### Compact project and workspace rows

**Enable it:** **Display → Settings… → Workspaces → Compact project/workspace rows**.

In **By project** mode, an expanded project with workspaces replaces its separate heading with rows such as:

```text
my-app: Fix login screen
my-app: Update dependencies
```

A project grip remains on the left for dragging the entire project; clicking it no longer opens a menu. The single **⋯** menu on the right contains workspace actions followed by **Project: name →** for project-wide actions. Group and parent-project choices open separate searchable steps with a **Back** button. Empty and collapsed projects retain their normal project row and menu.

On desktop and in the browser, the **MessageSquarePlus** button immediately left of **⋯** is a shortcut to Paseo's **+ → Agent** action. It opens a fresh draft tab in the clicked row's workspace on its host. Model selection, settings and message entry use Paseo's normal composer; the agent is created when the first message is submitted. The plugin has no separate model picker and copies no neighboring chat settings. The button is hidden on iOS/Android because the current SDK exposes no draft-tab navigation.

A project with no non-archiving workspaces also has **MessageSquarePlus** beside its existing **+** button. It opens Paseo's native first-workspace-and-chat form for that project and host. Hidden background and pinned workspaces still count, so filters do not make a project appear empty.

Creating the first workspace reveals its project automatically. In chat-title mode, an active workspace's sole normal root chat can seed a missing title selection during draft handoff, before Paseo reports chat focus. Its generated title then updates without an extra click. Saved choices are preserved, multiple chats are never guessed between, and later manual folding is respected.

A desktop/web adapter activates Paseo's native **+ → Agent** controls by their UI identifiers. A different workspace is opened first through `navigation.openWorkspace`; the current one needs no navigation. Opening a chat does not rewrite the URL/history, synthesize `popstate`, or dismiss the sidebar. If the native action is unavailable, the shortcut reports an error without falling back to URL navigation.

### Quick renaming in menus

The project/workspace **⋯** menu header has a pencil button. Click it or double-click the title to edit the name in place. **Enter** or the checkmark saves; **Escape** or the editor's cancel button discards the draft. Blurring does not save. Failures keep the draft available for retry. An empty field resets the custom name; an unchanged automatic name is not pinned as a custom one.

This changes Paseo's display name, never the folder or Git branch. Project renaming uses the plugin's RPC on the owning host, which needs the updated plugin installed/loaded. The existing workspace **Rename** action and project editing through **Project settings** remain available.

Compact mode can be combined with nested groups and host sections. For a denser list, the inherited **Text and spacing → Row spacing → Compact** setting also adjusts row height.

### Custom colors

**Use it:** open the decoration dialog through a group's icon or menu, **Project icon and color…** in a project's menu, or **Workspace color…** in a workspace's menu.

Instead of a single small palette, you get:

- **33 preset colors**: the original shades plus light and dark variants.
- A hue strip and a saturation/brightness field, usable with a mouse or touch.
- A **HEX** field for an exact six-digit color, such as `#7C3AED`.

Changes first appear in the dialog's preview. Press **Done** to save or **Cancel** to discard them. Custom colors are supported for groups, projects, and workspaces; icons and emoji remain available for groups and projects.

### Path tooltips and hidden empty sections

These improvements work immediately after installation:

- Hovering over a workspace in the desktop app or browser shows a tooltip with its path. This helps distinguish workspaces with similar names, including when chat titles are enabled.
- Empty **Ungrouped** sections, including per-host sections, are hidden. They temporarily reappear while dragging a project so you can move it out of a group.

## Features retained from the original plugin

The fork retains the core Project groups features:

- Create, rename, color, and collapse groups; move projects with a mouse or touch.
- Searchable Lucide icons and emoji for groups and projects.
- Collapse or expand the entire sidebar, with status indicators on collapsed rows.
- Parent–child agent relationships, relationship lines, and **By relation** mode.
- Workspace menus with pinning, labels, archiving, and read/unread state.
- Sorting, branch display, diff statistics, or activity timestamps through **Display**.
- Text size, row height, indentation, spacing between groups, and keyboard navigation.

For more about the original plugin, see the [upstream repository](https://github.com/topar12/paseo-project-groups).

## Where settings are stored

### Cross-host synchronization

Since **1.6.0**, the plugin's **Synchronization** settings can initialize a shared
configuration from a selected server and synchronize groups and decorations through
an open Paseo client. Every participating server needs a sync-capable installation.
Personal configuration never goes into Git. After initialization, the host-scoped
`sync` document is canonical; the legacy documents remain migration inputs.

See **[SYNC.md](SYNC.md)** (Russian) for the architecture, revisions, conflicts,
device cache, backups and recovery.

| Data | Storage scope |
| --- | --- |
| Groups, their hierarchy, project membership, and sub-projects | On the daemon; shared by its clients |
| Colors and icons for groups, projects, and workspaces | On the daemon; shared by its clients |
| Appearance, title mode, host sections, compact rows, and folding | Separately for each client device |
| Title source for each workspace | Computed from shared Paseo agent activity |

Existing groups, colors, and folding state are preserved when installing with the same `project-groups` ID. The title source is determined by agent activity; the text itself is read from Paseo and updates when the chat is renamed.

The plugin does not contact external services or launch other programs. Operations unavailable through the plugin API, such as removing a project, use a local connection to the daemon.

## Development

```bash
npm ci
npm test
npm run typecheck
```

To check changes in Paseo, install the local checkout with the `project-groups` ID and reload the plugin as described above. Before finishing changes, run both local checks: `npm test` and `npm run typecheck`.

`npm run lint` enforces a 600-line file limit, including tests, comments and blank lines. Current violations and the module-splitting plan are listed in [REFACTORING.md](REFACTORING.md); this check reports errors until that refactor is complete.

## License

MIT. Original plugin: [topar12/paseo-project-groups](https://github.com/topar12/paseo-project-groups); fork: [Bugathur/paseo-project-groups](https://github.com/Bugathur/paseo-project-groups).
