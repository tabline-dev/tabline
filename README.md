# Tabline

**A local web board and kanban for many Claude Code sessions, with a plan for every task that you and Claude both edit.**

**The problem.** Without a plan outside the session, you either paste every task into the terminal at once, with no order, priorities or tracking, or keep each session's plan in your head. Then there is no telling how far each session has got or what is still left to do. Tabline keeps the plan apart from the session, on a board, and both of you run it: you add, reorder and send steps from the board, while the session writes its own steps and checks off each one it finishes. So you always see how far every session has got and what is left.

![The Tabline board: a new step is written in the plan, sent to the session, and checked off when the session finishes it](https://tabline.tech/assets/video/flow.gif)

Each task gets a card with its own plan and notes, kept apart from the sessions in a local SQLite database. You start, watch and answer Claude Code sessions from the board in your browser; they run in tmux on your machine, with no account and no cloud. Sessions work through the plan and check off the steps, and you reorder and add steps from one page. When a session ends, the plan stays, and the next session picks it up.

The plan works both ways. Claude Code writes the plan and checks off the steps it finishes. You add, reword, reorder and delete steps on the board, and send them to the session one at a time or all at once; with Auto-send each new step goes to the session as soon as it is free. A step the session reworded is marked as edited, and the history shows who changed what.

## Install

```sh
npm i -g @tabline-dev/tabline && tabline
```

You need Node 24 and [Claude Code](https://code.claude.com/docs/en/setup), on Linux, macOS or Windows through WSL 2 (not tested yet).

The first run asks once before it adds what is missing: tmux, its Claude Code plugin and its status line. Then it opens the board in your browser. Next time, `tabline` opens the board right away.

On some Linux systems npm also has to compile the terminal module; see the [requirements](https://docs.tabline.tech/getting-started/install/).

## What you can do

- **Plan outside the session.** Steps, sub-steps and several lists on each card. Send one step or all of them to the session.
- **See who needs you.** Each session shows whether it is working, asking or done, and you can answer its questions on the board.
- **Work in the terminal.** Every session runs in tmux and opens next to its plan. Closing the page does not stop it.
- **Keep the results.** Notes, attachments and the files a session made stay with the card.
- **Pause at the limit.** Hold a session near your Claude usage limit and resume it after the reset.
- **Leave the desk.** Open the board on your phone through your own relay server, or talk to a session through its Telegram bot.

## Start

1. Run `tabline`.
2. Press New session, choose a folder and give the task a name.
3. Ask Claude Code for the work. It writes the plan on the card and checks off each step.

Sessions you start yourself with `claude` get a card too, once they have a plan.

## Your data

Cards, plans and sessions stay on your computer, in `~/.tabline`. The board listens only on 127.0.0.1, needs no account and sends anonymous usage statistics only if you agree when it asks. Once a day it asks npm whether a newer version is out.

## Update

```sh
tabline update
```

Sessions use the same command to keep their cards current, and [you can too](https://docs.tabline.tech/reference/tabline/).

## Documentation

[docs.tabline.tech](https://docs.tabline.tech/): [first board](https://docs.tabline.tech/getting-started/first-board/), [plans and lists](https://docs.tabline.tech/board/plans-and-lists/), [phone and relay](https://docs.tabline.tech/remote/phone-and-relay/), [Telegram](https://docs.tabline.tech/sessions/telegram/), [known limitations](https://docs.tabline.tech/known-limitations/).

Questions and bugs: [GitHub issues](https://github.com/tabline-dev/tabline/issues) or support@tabline.tech. To change the code, start with [CONTRIBUTING.md](https://github.com/tabline-dev/tabline/blob/main/CONTRIBUTING.md).

## License

[FSL-1.1-MIT](https://github.com/tabline-dev/tabline/blob/main/LICENSE): use it for anything except a competing product or service. Each version becomes MIT two years after its release.

Tabline is an independent project, not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic.
