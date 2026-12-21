# Contributing

The product is called Tabline. The command is `tabline`, its data is in `~/.tabline` and its variables start with `TABLINE_`. The older name `tracker` stays in the npm workspaces `@tracker/*`, the plugin id, the tmux socket and the database file.

## Setup

Node 24 or newer is required. The TypeScript in `core`, `server` and `cli` runs directly on Node without a build step; only the board in `packages/web` is built, with Vite.

    npm install
    npm run check

`npm run check` runs the type checker, ESLint, Biome, the no-comments check, the tests and the production build of the board. CI runs the same command, so a green local check means a green CI.

`npm run pack:release` builds the npm package `@tabline-dev/tabline` in `dist/`: `scripts/build-release.ts` bundles `cli`, `server` and `core` into JavaScript with Rolldown, one file per source file at the same path, since Node does not strip types under `node_modules`, and adds the board build, the relay source a relay deploy uploads, the relay deploy templates and the plugin. It also bundles `node-pty` (`scripts/bundled-pty.ts`) without debug files and with the Linux x64 module built on the packing machine, so most installs compile nothing; pack the release on Linux x64, and packing refuses a module that needs glibc newer than 2.34. `dist/tabline/package.json` is the root manifest without its repository-only fields, with the outside dependencies of those packages. Before a release, bump `version` and rewrite `releaseNotes` in the root `package.json`: `added` and `fixed` are short lines the board shows in its update window, both to boards that can update to this release (read from npm) and to boards that just did (read from the installed package).

## Layout

- `packages/core`: the SQLite schema and every operation on cards, plan items, notes and sessions. It knows nothing about HTTP, terminals or Claude Code.
- `packages/cli`: the `tabline` command and the `tabline hook <event>` entry points that Claude Code calls.
- `packages/server`: the board's HTTP API, the `/events` WebSocket, tmux launching and reconciliation, and the `/term` WebSocket that attaches a browser terminal through `node-pty`, on top of `core`.
- `packages/web`: the board, React and Vite. It talks to the server over HTTP and WebSocket only; from `core` it imports only `@tracker/core/types`, `@tracker/core/claude-arguments`, the pure parser of Claude arguments the server checks with too, and `@tracker/core/step-status`, the one function that names a step's status for the board and `tabline`.
- `packages/relay`: the relay server that forwards browser traffic to a board through the tunnel the board opens, and `protocol.ts`, the tunnel's frame format shared with the board.
- `packages/cloud`: the account server (sign-in by email code, board sessions, the Pro plan and its Ed25519-signed entitlement), and `entitlement.ts`, the entitlement check a board may import on its own.
- `deploy/relay`: `install.sh` and `uninstall.sh`, thin wrappers that install or remove a relay over SSH with the same remote scripts the board uses. Those scripts, the systemd and nginx templates and the relay package builder live in `packages/server/src/relay-deploy`; `packages/server/test/relay-deploy-scripts.test.ts` checks them against a fake `ssh`.
- `deploy/cloud`: the owner's `install.sh` and `uninstall.sh` for the cloud, on the same module (`cloud-scripts.ts` and the `cloud-*` templates); `packages/server/test/cloud-deploy-scripts.test.ts` checks them against a fake `ssh`.
- `plugin`: the Claude Code plugin (hooks and the `tracker` skill).

Dependencies point down only: `cli` uses `server` and `core`, `server` uses `core` and only `protocol.ts` from `relay`, `relay` and `cloud` use nothing in the repo, the board may take only `entitlement.ts` from `cloud` (through `@tracker/core/account`, which `tabline` hooks never load; ESLint allows the import only in `packages/core/src/account-file.ts`), `web` uses neither at runtime. `tabline` loads the server lazily, so hooks never pay for it.

## tmux and install scripts

The tmux and terminal tests need tmux; without it they are skipped, and CI installs it. Tests never touch your own tmux server or the real `claude`: `TABLINE_TMUX_SOCKET` makes every tmux call use a private `-L` socket and `TABLINE_CLAUDE` replaces the program a session runs (see `packages/server/test/tmux-harness.ts`).

`node-pty` is the only dependency allowed to run an install script. `.npmrc` sets `strict-allow-scripts`, and `allowScripts` in `package.json` lists the exact versions allowed (`node-pty`) and denied (`fsevents`, macOS only). A new dependency with an install script fails `npm install` until it is reviewed and listed there.

## Working on the board

    tabline board --allow-origin http://localhost:5173
    npm run dev:web

Vite serves the board with hot reload on port 5173 and forwards `/api`, `/events` and `/term` to the running server.

Open the Vite page at http://localhost:5173, not at 127.0.0.1: that origin is the one `--allow-origin` allows. `TABLINE_BOARD_URL` points Vite's proxy at a server on another address (default http://127.0.0.1:4477). The Vite dev server injects the real token into its page at localhost:5173, so run it only on a machine you do not share. `npm run build` writes the production board to `packages/web/dist`, which `tabline board` serves.

## Rules

**No comments in code.** Not `//`, not `/* */`, not JSDoc, not TODO. If code needs explaining, change the code: a better name, a smaller function, a type that rules out the wrong value. Explain _why_ in the commit message and _what must hold_ in a test. Allowed on their own line, without a justification: `// @ts-expect-error`, `// eslint-disable-next-line <rule>`, `// biome-ignore <rule>: <reason>` (Biome requires the reason), `/// <reference />`. `npm run check:comments` enforces this.

**Names carry the meaning.** Functions are verbs (`attachSessionToCard`), values are nouns (`doneCount`). No abbreviations except `id`, `db` and conventional Node names (`args`, `env`, `cwd`, `io`).

**Tests describe behaviour.** A test name is a sentence about what the system does (`keeps the existing card when the same session is seen again`). Write the failing test first, then the code. Tests use a real SQLite file in a temp directory; do not mock the database.

**Errors.** Domain failures are classes in `packages/core/src/errors.ts` extending `TrackerError`. Every error `tabline` prints starts with `tabline: `. The CLI prints a domain or usage error's message and exits with 1; any other failure prints `tabline: <first line>` and exits with 2, and `TABLINE_DEBUG=1` prints its stack. Hooks never fail: they log to `~/.tabline/errors.log` and exit 0, because a broken Tabline must not break a Claude Code session.

**Types.** Strict TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Only erasable syntax (no enums, namespaces or constructor parameter properties), since Node runs the source directly. No `any`; read SQLite rows through `packages/core/src/columns.ts`.

**Formatting** is Biome's job: `npm run format`.

## Commits

One line in English, under 20 words, saying what the change does.
