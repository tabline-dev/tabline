# Tabline plugin for Claude Code

This plugin connects Claude Code sessions to [Tabline](https://tabline.tech), a local web board for running many sessions at once. Each session gets a card on the board. The card keeps the plan: steps, sub-steps, notes and shared files. Both you and the session edit the plan, and it stays on the card after the session ends.

## What it adds

- Hooks that tell the board when a session starts, works, asks a question, finishes or stops, so the board shows each session's state and progress.
- A `tracker` skill that teaches the session to keep its card current: start and check off steps, add notes and share files with `tabline` commands.

## Setup

You need Node 24 and Claude Code. Install the board and run it:

```sh
npm i -g @tabline-dev/tabline && tabline
```

The first run asks once before it adds this plugin, tmux and the status line, then opens the board in your browser. Start sessions from the board. The hooks only talk to the board on your own machine, at `127.0.0.1`.

Documentation: https://docs.tabline.tech
