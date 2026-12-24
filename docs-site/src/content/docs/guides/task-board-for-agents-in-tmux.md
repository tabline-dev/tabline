---

title: A task board for Claude Code agents in tmux
description: How to run several Claude Code agents in tmux and keep a task board over them, so you see each agent's plan, progress and state in one place.
---

tmux is the usual way to keep several Claude Code agents running: one window or session per agent, detached when you close the terminal, attached again later. It keeps the processes alive, but it does not tell you what each agent is working on, how far it has got, or which one is waiting for you. This page shows how Tabline puts a task board over agents that run in tmux.

## Agents stay in tmux

Every session Tabline starts is an ordinary tmux session in the project folder of its card, named `tabline-…`:

```sh
tabline run --card 12            # start Claude Code for card 12 and attach
tabline run --card 12 --detached # start it in the background
tmux attach -t tabline-...       # attach from any terminal, as usual
```

The board in the browser attaches to the same tmux pane, so you can read and type to the agent there or in your terminal. Closing the browser only detaches. A Claude Code session that runs in a plain terminal can move into tmux from the board; it is resumed with the same arguments. See [Sessions in tmux](/sessions/tmux/).

## The board over them

- **A card per task.** Each card has a plan of steps that the agent and you both edit, plus notes and the files the agent shares.
- **States at a glance.** Each card's tab shows whether its agent is asking you something, working, paused at the usage limit, ready, idle or ended. An agent that asks a question opens its tab and, if you turn notifications on, the browser tells you.
- **Answers on the card.** When an agent asks a question, it appears at the bottom of its card, so you answer without hunting for the right tmux window.
- **All projects on one page.** Cards from different repositories sit side by side, grouped into spaces.
- **Usage limits.** The board shows the 5-hour and 7-day usage and can pause an agent before the limit you set.

## A typical loop

1. Create a card for the task and write the first steps, or let Claude write them.
2. Start a session from the card. It runs in tmux in the card's folder.
3. Watch the tabs. Steps get checked off as the agent works; a question brings its card forward.
4. Add or reorder steps on the board. Send them now, or turn on Auto-send so each reaches the agent when it is free.
5. When the session ends, the plan stays on the card for the next one.

## Try it

`npm i -g @tabline-dev/tabline && tabline` starts the board on 127.0.0.1. It needs Node 24 and Claude Code, offers to install tmux on the first run, and runs on Linux, macOS and WSL 2. See [Install](/getting-started/install/).
