---

title: Your first board
description: Start the board and let a Claude Code session create its first card.
---

Open the board with `tabline`, or with `tabline board`, which does not open the browser. Both print a link whose `#token=` part signs this browser in; the token is kept in the browser's storage for that address. The board listens only on 127.0.0.1 and every API request needs the token, so other local users and other sites cannot use the board without it. Changes made by sessions show up on the open page within a second.

Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `tabline card list --all` and `tabline card show <id>`.

The plugin's hooks call `tabline`, which must be on the PATH that Claude Code sees; the status line does not need it.

## Start a session from the board

In the board, New session asks for a folder and a session name, adds the folder as a project if it is new, makes a card with that name and starts Claude Code for it in tmux. From the command line, `tabline run --card <id>` does the same for an existing card. See [Sessions in tmux](/sessions/tmux/).

## Where to go next

- [The workbench](/board/workbench/) explains the views, tabs and panes.
- [Plans and lists](/board/plans-and-lists/) explains how a session works through a card's steps.
- [tabline reference](/reference/tabline/) lists every command.
