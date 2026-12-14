---

title: Troubleshooting
description: What trk prints when something fails and how to see more.
---

An unexpected failure prints `trk: <first line>` and exits with 2; run with `TRK_DEBUG=1` to print the stack. Domain and usage errors, such as an unknown card, print `trk: <message>` and exit with 1.

Hooks never fail: they log to `~/.tracker/errors.log` and exit 0, because a broken Tabline must not break a Claude Code session.

If the board answers "The Tabline database is newer than this trk; restart trk board / update trk", stop the running board and start it again from the upgraded install. See [Upgrading](/getting-started/new-machine/#upgrading).
