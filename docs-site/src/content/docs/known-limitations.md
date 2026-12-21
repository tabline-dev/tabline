---

title: Known limitations
description: Where Tabline cannot check or do something, and what to do instead.
---

The board checks which program runs in a session's pane before it types into it, signals it or resumes it. On Linux it reads `/proc`; elsewhere, as on macOS, it reads `ps`, which gives no process environment and splits command lines at spaces, so a `claude` installed under a path with spaces is not recognised and sessions started from the board are not found by their card. When neither works, the board refuses with "The board cannot check which program runs in the session pane" instead of guessing.

After `/clear` the new session keeps the card only when Claude Code exports `CLAUDE_PID` or the session runs in tmux; otherwise it starts without a card.

A session started outside tmux cannot be shown in the browser and in its own terminal at once: moving it into the board ends it in the original terminal. Start sessions with `tabline run` when you want both, since a tmux session can be attached from a normal terminal and from the board together.

The plan's order is the order the session works in. Drag steps on the board to change it; when the Plan pane shows steps by state, a step moves only among the steps in the same state. A session that takes a step out of turn moves it first with `tabline plan move <n> <to>`, and Send open steps asks for the steps in that order. Step numbers can change when someone reorders or deletes steps; `tabline plan check`, `uncheck`, `edit`, `remove` and `move` echo the step they touched so an agent can notice.

## License

Tabline is source-available under the [Functional Source License, Version 1.1, MIT Future License](https://github.com/tabline-dev/tabline/blob/main/LICENSE) (FSL-1.1-MIT). You may use it, change it and run it on your own machines, including inside a company. You may not offer it, or something built from it, as a commercial product or service that competes with it. Each version becomes available under the MIT license two years after its release.
