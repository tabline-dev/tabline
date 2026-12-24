---

title: A plan you and Claude both edit, or a spec file in the repo
description: When a spec or plan file in the repository is enough for Claude Code, and when a plan on a board that you and Claude both edit works better.
---

Many people keep the plan for Claude Code in a file: `PLAN.md`, `TODO.md`, a spec next to the code, or a Spec Kit folder. Claude reads it, works through it and ticks items off. For one session on one task this works well. This page is about where it stops working, and what a plan on a board changes.

## What a spec file does well

- It lives in the repository, so it is versioned with the code and reviewed in the same pull request.
- Claude reads it like any other file, with no extra tools.
- It is a good place for decisions that should outlive the task: the design, the constraints, the acceptance criteria.

If you run one session at a time and the plan is mostly a design document, a file is the simpler choice.

## Where a file gets in the way

- **Several sessions, one file.** Two sessions that edit the same `PLAN.md` overwrite each other's ticks, or one waits for the other's commit.
- **Progress is hidden in the file.** To know how far a session has got you open the file, in each project, and read it. Nothing tells you which session is waiting for you.
- **Your edits do not reach a running session.** If you add or reorder a step while Claude works, the session does not know until you tell it in the terminal.
- **Status pollutes history.** Ticking items off produces commits or uncommitted changes that have nothing to do with the code.
- **Plans across projects live apart.** Each repository has its own file, so there is no single view of all the work.

## What a plan on a board changes

In Tabline every task is a card, and the plan of steps belongs to the card, not to a file or to a session:

- Claude adds steps, rewords them and checks them off with the `tabline plan` commands; you do the same on the board. The history shows who changed what, and neither side silently overwrites the other.
- A step you add reaches the session when you send it, or as soon as the session is free with Auto-send.
- Each card shows how many steps are done and whether its session is working, asking you something or idle, for every project on one page.
- When a session ends, the plan stays on the card, and the next session picks it up where the last one stopped.
- The plan stays out of the repository, so status changes never touch your git history.

See [Plans and lists](/board/plans-and-lists/) for the details.

## Using both

The two fit together. Keep the spec in the repository for what should be reviewed with the code, and the plan on the card for the steps of the work and their progress. A note on the card can point to the spec file, and a session can be told to read it before it starts on the plan.

## Try it

`npm i -g @tabline-dev/tabline && tabline` starts the board on your machine. It needs Node 24 and Claude Code, runs on Linux, macOS and WSL 2, and needs no account. See [Install](/getting-started/install/).
