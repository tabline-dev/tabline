# Contributing

## Setup

Node 24 or newer is required. The code runs as TypeScript directly on Node, there is no build step.

    npm install
    npm run check

`npm run check` runs the type checker, ESLint, Biome, the no-comments check and the tests. CI runs the same command, so a green local check means a green CI.

## Layout

- `packages/core`: the SQLite schema and every operation on cards, plan items, notes and sessions. It knows nothing about HTTP, terminals or Claude Code.
- `packages/cli`: the `trk` command and the `trk hook <event>` entry points that Claude Code calls.
- `plugin`: the Claude Code plugin (hooks and the `tracker` skill).

Dependencies point down only: `cli` uses `core`, never the other way.

## Rules

**No comments in code.** Not `//`, not `/* */`, not JSDoc, not TODO. If code needs explaining, change the code: a better name, a smaller function, a type that rules out the wrong value. Explain _why_ in the commit message and _what must hold_ in a test. Allowed on their own line, without a justification: `// @ts-expect-error`, `// eslint-disable-next-line <rule>`, `// biome-ignore <rule>: <reason>` (Biome requires the reason), `/// <reference />`. `npm run check:comments` enforces this.

**Names carry the meaning.** Functions are verbs (`attachSessionToCard`), values are nouns (`doneCount`). No abbreviations except `id`, `db` and conventional Node names (`args`, `env`, `cwd`, `io`).

**Tests describe behaviour.** A test name is a sentence about what the system does (`keeps the existing card when the same session is seen again`). Write the failing test first, then the code. Tests use a real SQLite file in a temp directory; do not mock the database.

**Errors.** Domain failures are classes in `packages/core/src/errors.ts` extending `TrackerError`. The CLI prints their message and exits with 1. Hooks never fail: they log to `~/.tracker/errors.log` and exit 0, because a broken tracker must not break a Claude Code session.

**Types.** Strict TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Only erasable syntax (no enums, namespaces or constructor parameter properties), since Node runs the source directly. No `any`; read SQLite rows through `packages/core/src/columns.ts`.

**Formatting** is Biome's job: `npm run format`.

## Commits

One line in English, under 20 words, saying what the change does.
