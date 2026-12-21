---

title: tabline command reference
description: Every tabline command and its options.
---

`tabline` alone starts the board. `tabline --version` prints the version. The list below is the output of `tabline --help`.

Commands that act on a card take `--card <id>`; without it they use the card of the session they run in. Plan commands act on the card's working list unless given `--list <name>`. See [Plans and lists](/board/plans-and-lists/).

## Cards

| Command                                                                    | Meaning                                     |
| -------------------------------------------------------------------------- | ------------------------------------------- |
| `tabline card show [<id>]`                                                 | Print a card with its plan and notes.       |
| `tabline card list [--all]`                                                | List cards.                                 |
| `tabline card new "<title>" [--item "<text>"]... [--description "<text>"]` | Create a card, optionally with first steps. |
| `tabline card take <id>`                                                   | Attach the current session to a card.       |
| `tabline card done [<id>]`                                                 | Mark a card done.                           |

## Plan

| Command                                                          | Meaning                                                                       |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `tabline plan check <n> [--list <name>] [--card <id>]`           | Check step `n`.                                                               |
| `tabline plan uncheck <n> [--list <name>] [--card <id>]`         | Uncheck step `n`.                                                             |
| `tabline plan start <n> [--also] [--list <name>] [--card <id>]`  | Mark step `n` as the one being worked on; `--also` keeps other started steps. |
| `tabline plan queue <n> [<n> ...] [--list <name>] [--card <id>]` | Show the steps as queued: the session will do them next.                      |
| `tabline plan pause <n> [--list <name>] [--card <id>]`           | Pause step `n`.                                                               |
| `tabline plan resume <n> [--list <name>] [--card <id>]`          | Resume step `n`.                                                              |
| `tabline plan add "<text>" [--list <name>] [--card <id>]`        | Add a step.                                                                   |
| `tabline plan edit <n> "<text>" [--list <name>] [--card <id>]`   | Reword step `n`.                                                              |
| `tabline plan remove <n> [--list <name>] [--card <id>]`          | Delete step `n`.                                                              |
| `tabline plan move <n> <to> [--list <name>] [--card <id>]`       | Move step `n` to position `to`.                                               |
| `tabline plan lists [--card <id>]`                               | Print the lists with their open and total steps.                              |
| `tabline plan add-list "<name>" [--card <id>]`                   | Add a list, for example for a new stage of the work.                          |
| `tabline plan work-on "<list name>" [--card <id>]`               | Make a list the working one, unless steps of the current one are queued.      |

`check`, `uncheck`, `edit`, `remove` and `move` also take a sub-step number, such as `3.2`; `tabline plan add "<text>" --under 3` adds a sub-step to step 3.

## Notes and files

| Command                               | Meaning                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `tabline note "<text>" [--card <id>]` | Add a note to the card.                                                   |
| `tabline share <path> ["<title>"]`    | Offer a file on the card. See [Notes and files](/board/notes-and-files/). |
| `tabline share --list`                | Print the session's shared files.                                         |

## Sessions

| Command                                                                                                | Meaning                                                                                             |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `tabline session resume [--card <id>] [--force]`                                                       | Lift a pause. See [usage and pausing](/sessions/usage-limits/).                                     |
| `tabline session icon <emoji\|none>`                                                                   | Set or remove the icon of the session it runs in.                                                   |
| `tabline run [--card <id>] [--resume <session_id>] [--profile <name>] [--detached] [-- <claude args>]` | Start or resume Claude Code in tmux. See [Sessions in tmux](/sessions/tmux/).                       |
| `tabline statusline [--install [--replace]]`                                                           | The status line command that records usage; `--install` writes it to Claude Code's `settings.json`. |
| `tabline hook <event>`                                                                                 | Entry point that Claude Code's hooks call. You do not run it yourself.                              |

## Spaces

| Command                                | Meaning         |
| -------------------------------------- | --------------- |
| `tabline space list`                   | List spaces.    |
| `tabline space add <name> <folder>...` | Add a space.    |
| `tabline space remove <name>`          | Remove a space. |

See [Spaces](/board/spaces/).

## Board and remote access

| Command                                                     | Meaning                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `tabline start [--port <n>]`                                | Set up what is missing, start the board and open it; `tabline` alone does the same. |
| `tabline setup`                                             | Ask again about tmux, the plugin and the status line.                               |
| `tabline board [--port <n>] [--allow-origin <origin>]...`   | Start the board and print its link.                                                 |
| `tabline remote connect <relay-url> [--secret-file <path>]` | Enroll this board with a relay.                                                     |
| `tabline remote status`                                     | Show the relay and the remote access switch.                                        |
| `tabline remote disconnect`                                 | Forget the relay.                                                                   |

See [Phone and relay](/remote/phone-and-relay/).
