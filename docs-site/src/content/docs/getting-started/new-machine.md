---

title: Setup by hand
description: The steps behind the one-line install, for a source checkout or when you prefer to run them yourself.
---

`npm i -g @tabline-dev/tabline && tabline` does all of this for you; see [Install](/getting-started/install/). In a source checkout, `tabline setup` does steps 2 and 3 after step 1.

1. Install `tabline`:

   ```sh
   git clone https://github.com/tabline-dev/tabline && cd tabline
   npm install
   npm run build
   (cd packages/cli && npm link)
   ```

   Or install the released package from npm, which puts `tabline` on the PATH and carries the plugin:

   ```sh
   npm install -g @tabline-dev/tabline
   cd "$(npm root -g)/@tabline-dev/tabline"
   ```

2. Add the plugin marketplace and install the `tabline` plugin, which brings the hooks and the `tracker` skill:

   ```sh
   claude plugin marketplace add "$PWD"
   claude plugin install tabline@tabline
   ```

3. Install the status line, so the board sees your Claude usage:

   ```sh
   tabline statusline --install
   ```

   It prints what it writes to `settings.json` in `$CLAUDE_CONFIG_DIR` when that is set, else in `~/.claude`. The command it writes names `node` and the `tabline` entry by absolute paths, so it works in shells where `tabline` is not on the PATH; run it again after moving or upgrading Node. It refuses to replace a status line you already have unless you pass `--replace`.

4. Start the board:

   ```sh
   tabline board
   ```

Then see [Your first board](/getting-started/first-board/).

## Upgrading

If you installed the npm package, run `tabline update`: it installs the latest release with `npm install -g @tabline-dev/tabline@<version>` and updates the plugin with `claude plugin marketplace update tabline` and `claude plugin update tabline@tabline`. Then restart `tabline board` and the running sessions. The board checks npm once a day. When a newer release is out, it opens a window once with the version, what the release adds and what it fixes, and a button that copies `tabline update`; later, **Update to &lt;version&gt;** in the status bar opens that window again. After the update, the first time you open the board it shows what is new in the installed release. Each browser remembers which windows it has shown.

Tabline 0.1.1 and earlier installed the plugin as `tracker@tracker`. After updating from such a release, start `tabline board` or run `tabline setup`: it removes the old plugin and installs `tabline@tabline`. `tabline update` from an older release reports that the plugin was not updated, which is expected.

From a git checkout, stop `tabline board` first, then `git pull`, run `npm install && npm run build` again and start `tabline board`. Run `claude plugin update tabline@tabline` so sessions get the current hooks and skill, and restart running sessions to load it.

The first `tabline` command or hook after the pull upgrades the database, and an older `tabline` cannot read it again: a board still running from before the pull answers "The database is newer than this Tabline; restart tabline board or run tabline update" until you restart it.

Version 0.5.0 of the plugin adds the PostToolUse, PostToolUseFailure, PermissionDenied, Interrupt and SubagentStop hooks. They keep a session marked working while it or its subagents use tools, end Asking once the main agent's tool has run or was denied, and mark the turn done when you deny a permission or press Esc. They need Claude Code 2.1.335 or newer; until you update and restart, a session whose subagents work alone shows as ready or idle.
