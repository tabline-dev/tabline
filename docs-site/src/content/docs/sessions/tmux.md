---

title: Sessions in tmux
description: Starting, resuming, moving and ending Claude Code sessions in tmux with tabline run and the board terminal.
---

`tabline run --card <id>` starts Claude Code for that card in a tmux session named `tabline-…` in the card's project folder and attaches it to your terminal; `tabline run --resume <session id>` resumes a session the same way, and arguments after `--` go to `claude`. Add `--detached` to leave it running in the background.

Inside tmux, `tabline run` switches your client to the new session when it runs on the same tmux socket; otherwise it prints the `tmux attach` command instead of nesting.

## Remembered arguments

Tabline remembers the arguments after `--` for each session it launches (for example `tabline run -- --channels plugin:telegram@claude-plugins-official`), never the `--resume` it adds itself. Resume and Move on the board, and `tabline run --resume <session id>` without `--`, start the session again with the same arguments; `tabline run --resume <session id> -- <args>` uses the arguments given instead, and a bare `--` starts it with none. Sessions started before this have no remembered arguments and resume with none.

When the board moves a session started in a plain terminal, it reads the original Claude Code's arguments on Linux and keeps them only if every one is a flag it knows (`--channels`, `--model`, `--permission-mode`, `--add-dir`, `--settings`, `--mcp-config`, `--append-system-prompt`, `--fallback-model`, `--dangerously-skip-permissions`, `--verbose`; resume and session flags are dropped); with anything else, such as a prompt, it moves the session with no flags. `tabline run --resume` starts the session in the folder it last ran in, like Resume on the board.

## The Terminal pane

In the workbench, the Terminal pane of a live tmux session attaches by itself when the card's tab is active. Closing the card's tab only detaches; the session keeps running.

### Moving a session into the board

A session that runs in an ordinary terminal outside tmux moves into the board when its Terminal pane shows and the session is ready or idle: the board stops the original Claude Code process (SIGTERM, only if it is your own `claude` process), resumes the session in tmux and attaches it. The original terminal shows Claude Code exiting.

While that session is working or asking you something, nothing is stopped: the pane says so and offers Move here, which stops it mid-task. If the original does not exit within five seconds, the pane falls back to Resume here (close the original first).

### Keys the terminal keeps back

The board terminal keeps Ctrl+Z, Ctrl+\\ and Ctrl+4, which terminals send as Ctrl+\\ (Cmd+Z and Cmd+\\ on macOS), from the session, since they would suspend or kill Claude Code, and says so in a short note; Ctrl+C and Ctrl+D still reach it.

If the session's Claude Code is stopped anyway, for example by a signal from elsewhere, the pane says "Claude Code is stopped" and Continue sends it SIGCONT, after the same checks as stopping (your own `claude`, in the session's pane, not taken over by a later session).

### Ending a session

Typing `/exit` or `/quit` at Claude Code's prompt in the board terminal does not close the session: the board keeps that Enter back and says "Closing the session from the board is off; use End session in the session settings". It follows the line as you type it and only holds back an Enter whose line is `/exit` or `/quit`, or the start of either from three characters (`/ex`, `/exi`, `/qu`, `/qui`), since Claude Code's command menu completes those to the command; Escape keeps the line, and after a paste, an arrow key or Tab it stops following until the next line you submit, so then the command goes through.

To end a session on purpose, use End session in the session settings, which asks first, then presses Ctrl+C in the session's pane to clear the prompt (it also stops a turn in progress) and types `/exit`, after the same checks as sending steps.

### When the process exits

Sessions the board starts, and those `tabline run --detached` starts, keep their tmux pane when Claude Code exits (`remain-on-exit on`, set on that `tabline-…` session only; a `tabline run` in the foreground returns you to your shell as before), so if it exits anyway, for example after Ctrl+D twice or a crash, nothing is lost. When the process in the pane exits, the pane says "The session ended" and offers Resume, which starts the session again with its remembered arguments and then closes the dead pane.

The board also closes a `tabline-…` session whose panes have all been dead for ten minutes with no client attached, on the tmux sockets its sessions were seen on; Resume still works afterwards. Otherwise, when there is nothing to attach, the pane shows Resume when the session has ended, Start session when there is none, and Open terminal after a dropped connection. Sessions whose tmux pane disappears are marked ended within ten seconds. A tmux setting that closes the session by itself at once, such as `destroy-unattached on`, shows up as "exited as soon as it started".

## Session icons

The session settings give a session an icon: pick one of thirty ready emoji (arrow keys move through the grid, Enter picks), type or paste any single emoji, upload a photo, or remove it. The icon appears before the session's name in its tab, the `+` list, the card heading, the Terminal pane title, the card's Sessions history and desktop notifications.

Upload photo takes a PNG, JPEG, WebP or GIF image. The browser crops it to the centre square and shrinks it to 64×64 pixels before sending it, so the original never leaves your device. The board keeps it in `~/.tabline/session-icons`, named by the SHA-256 of its content, and a paired device that sees the session loads it like any other part of the board. Desktop notifications leave a photo icon out of their title, since a notification title holds only text. A new session that joins the card, after `/clear` or a fresh Start, takes the icon of the card's previous session unless it has one of its own. `tabline session icon <emoji|none>` sets or removes the icon of the session it runs in.
