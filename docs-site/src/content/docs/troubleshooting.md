---

title: Troubleshooting
description: What tabline prints when something fails and how to see more.
---

An unexpected failure prints `tabline: <first line>` and exits with 2; run with `TABLINE_DEBUG=1` to print the stack. Domain and usage errors, such as an unknown card, print `tabline: <message>` and exit with 1.

Hooks never fail: they log to `~/.tabline/errors.log` and exit 0, because a broken Tabline must not break a Claude Code session.

If the board answers "The database is newer than this Tabline; restart tabline board or run tabline update", stop the running board and start it again from the upgraded install. See [Upgrading](/getting-started/new-machine/#upgrading).
