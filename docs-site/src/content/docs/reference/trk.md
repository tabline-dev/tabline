---

title: trk command reference
description: Every trk command and its options.
---

`trk` is the Tabline command line; `tabline` is the same command. `trk --version` prints the version. The list below is the output of `trk --help`.

Commands that act on a card take `--card <id>`; without it they use the card of the session they run in. Plan commands act on the card's working list unless given `--list <name>`. See [Plans and lists](/board/plans-and-lists/).

## Cards

| Command                                                                | Meaning                                     |
| ---------------------------------------------------------------------- | ------------------------------------------- |
| `trk card show [<id>]`                                                 | Print a card with its plan and notes.       |
| `trk card list [--all]`                                                | List cards.                                 |
| `trk card new "<title>" [--item "<text>"]... [--description "<text>"]` | Create a card, optionally with first steps. |
| `trk card take <id>`                                                   | Attach the current session to a card.       |
| `trk card done [<id>]`                                                 | Mark a card done.                           |

## Plan

| Command                                                      | Meaning                                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `trk plan check <n> [--list <name>] [--card <id>]`           | Check step `n`.                                                               |
| `trk plan uncheck <n> [--list <name>] [--card <id>]`         | Uncheck step `n`.                                                             |
| `trk plan start <n> [--also] [--list <name>] [--card <id>]`  | Mark step `n` as the one being worked on; `--also` keeps other started steps. |
| `trk plan queue <n> [<n> ...] [--list <name>] [--card <id>]` | Show the steps as queued: the session will do them next.                      |
| `trk plan pause <n> [--list <name>] [--card <id>]`           | Pause step `n`.                                                               |
| `trk plan resume <n> [--list <name>] [--card <id>]`          | Resume step `n`.                                                              |
| `trk plan add "<text>" [--list <name>] [--card <id>]`        | Add a step.                                                                   |
| `trk plan edit <n> "<text>" [--list <name>] [--card <id>]`   | Reword step `n`.                                                              |
| `trk plan remove <n> [--list <name>] [--card <id>]`          | Delete step `n`.                                                              |
| `trk plan move <n> <to> [--list <name>] [--card <id>]`       | Move step `n` to position `to`.                                               |
| `trk plan lists [--card <id>]`                               | Print the lists with their open and total steps.                              |
| `trk plan add-list "<name>" [--card <id>]`                   | Add a list, for example for a new stage of the work.                          |
| `trk plan work-on "<list name>" [--card <id>]`               | Make a list the working one, unless steps of the current one are queued.      |

`check`, `uncheck`, `edit`, `remove` and `move` also take a sub-step number, such as `3.2`; `trk plan add "<text>" --under 3` adds a sub-step to step 3.

## Notes and files

| Command                           | Meaning                                                                   |
| --------------------------------- | ------------------------------------------------------------------------- |
| `trk note "<text>" [--card <id>]` | Add a note to the card.                                                   |
| `trk share <path> ["<title>"]`    | Offer a file on the card. See [Notes and files](/board/notes-and-files/). |
| `trk share --list`                | Print the session's shared files.                                         |

## Sessions

| Command                                                                                            | Meaning                                                                                             |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `trk session resume [--card <id>] [--force]`                                                       | Lift a pause. See [usage and pausing](/sessions/usage-limits/).                                     |
| `trk session icon <emoji\|none>`                                                                   | Set or remove the icon of the session it runs in.                                                   |
| `trk run [--card <id>] [--resume <session_id>] [--profile <name>] [--detached] [-- <claude args>]` | Start or resume Claude Code in tmux. See [Sessions in tmux](/sessions/tmux/).                       |
| `trk statusline [--install [--replace]]`                                                           | The status line command that records usage; `--install` writes it to Claude Code's `settings.json`. |
| `trk hook <event>`                                                                                 | Entry point that Claude Code's hooks call. You do not run it yourself.                              |

## Spaces

| Command                            | Meaning         |
| ---------------------------------- | --------------- |
| `trk space list`                   | List spaces.    |
| `trk space add <name> <folder>...` | Add a space.    |
| `trk space remove <name>`          | Remove a space. |

See [Spaces](/board/spaces/).

## Board and remote access

| Command                                                 | Meaning                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `trk start [--port <n>]`                                | Set up what is missing, start the board and open it; `tabline` alone does the same. |
| `trk setup`                                             | Ask again about tmux, the plugin and the status line.                               |
| `trk board [--port <n>] [--allow-origin <origin>]...`   | Start the board and print its link.                                                 |
| `trk remote connect <relay-url> [--secret-file <path>]` | Enroll this board with a relay.                                                     |
| `trk remote status`                                     | Show the relay and the remote access switch.                                        |
| `trk remote disconnect`                                 | Forget the relay.                                                                   |

See [Phone and relay](/remote/phone-and-relay/).
