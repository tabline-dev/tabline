# tracker

A local task board and workbench for people who run several Claude Code sessions at once,
across different projects.

Each card holds a plan: a checklist of what is done and what is left, plus notes.
A session attaches to a card and keeps it current while it works. You edit cards
in the web UI and work in the session behind a card in an embedded terminal, next to its plan.

Status: early. Cards, plans and notes work from the command line, from Claude Code sessions and from the web workbench, and the workbench opens each card's session in a browser terminal.

## Try it

Requires Node 24, Claude Code, and tmux for terminals (`sudo apt install tmux`), plus python3, make and a C++ compiler on Linux (Xcode command line tools on macOS), because `node-pty` is built by node-gyp on install. npm 11.16 or newer enforces the install-script policy in `.npmrc` (`strict-allow-scripts`); older npm ignores it. The `node` and `trk` on the PATH that Claude Code sees must be Node 24 (with nvm: `nvm alias default 24`).

    git clone <this repository> && cd tracker
    npm install
    npm run build
    (cd packages/cli && npm link)
    claude plugin marketplace add "$PWD"
    claude plugin install tracker@tracker

Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `trk card list --all` and `trk card show <id>`.

After `git pull`, run `npm install && npm run build` again, otherwise `trk board` serves the old board, and run `claude plugin update tracker@tracker` so sessions get the current hooks and skill (restart running sessions to load it).

Open the board with `trk board`. It prints a link whose `#token=` part signs this browser in; the token is kept in the browser's storage for that address. The board listens only on 127.0.0.1 and every API request needs the token, so other local users and other sites cannot use the board without it. Changes made by sessions show up on the open page within a second.

## The workbench

The web page is laid out like an editor. An activity bar on the left switches between three views: Dashboard (every project at a glance, with the sessions that need you first), Sessions and Settings (theme, text size, terminal colors, notifications, projects, pane layout and the shortcut list).

Sessions shows one tab per card you are following. Tabs open by themselves when a session starts or begins waiting for you, and each tab carries an indicator for its state: working, needs you, idle or ended. Drag a tab along the strip to reorder the tabs, or move the active one with Alt+Shift+Left and Alt+Shift+Right; the order is remembered. The status bar counts the sessions that need you and filters by project.

An open card has two panes, Card (description, plan, notes, session history) and Terminal. Drag a pane by its title bar, or use its pane menu, to put it left, right, above or below the other; drag the separator to resize; maximize either pane. The layout is remembered.

In the Card pane, the fields for a new step or note wrap long text and grow with it; Enter adds, Shift+Enter starts a new line. Hover a step or note to delete it; the toast that follows, at the bottom of the Card pane, offers ✓ (keep it deleted) and ✕ (undo the delete) for six seconds, takes the keyboard focus on ✕ and waits while the pointer is over it. `trk plan remove <n>` deletes a step from the command line, and deleted steps leave the plan's numbering at once.

When the card's session is live in tmux, Send open steps next to the Plan heading types the open steps into the session as one message and presses Enter; the arrow on a step's row sends that step alone. A working session queues the message, and the board says so. The board types only into a pane that still runs the session's own Claude Code; if the pane now runs something else, it sends nothing and says why. The step the agent is on shows a spinner instead of its checkbox: the agent marks it with `trk plan start <n>`, and checking the step clears it. Each message also asks the agent to run `trk plan start <n>` and `trk plan check <n>` as it goes. The Auto-send switch in the Terminal pane's title bar makes the board send each step you add (from the board, or with `trk plan add` outside the card's own session) once the session is waiting or idle, one message for the steps added within two seconds; it never interrupts a working session.

Press Ctrl+K (Cmd+K on macOS) to open the card picker: type to find a card, create one, switch project, add a project or toggle notifications. The `+` button after the tabs lists the live sessions not already open, including those started without a card, by name and the full path of their project. The name is the card's title, else the session's own Claude Code title (the one `/rename` sets, or the one Claude Code generates), else the first line of its last reply. Choosing a session without a card makes a card for it, named the same way, and opens it. New session, at the top of that list, asks for a folder and a session name, adds the folder as a project if it is new, makes a card with that name and starts Claude Code for it in tmux. The agent in that session learns about its new card with your next prompt: when a session's card changed since its context was last given, the prompt hook hands it the card the way session start does. Alt+1 to Alt+9 jump to a tab, Alt+W closes the active tab and Alt+N opens the next card that needs you. Settings lists all shortcuts.

On Linux with GNOME Terminal, the embedded terminal takes the colours, font and cursor of your default GNOME Terminal profile. Choose Tracker under Settings → Terminal colors for the board's own look. When the program in the terminal follows the mouse, as Claude Code does, the wheel and the touchpad scroll it by one line per text line of movement, without the damping xterm.js applies; Settings → Terminal scroll speed makes that slower or faster.

Desktop notifications are off by default. Turn them on with the bell in the status bar or in Settings, and the browser tells you when a session starts waiting for you while you are in another window.

## Sessions in tmux

`trk run --card <id>` starts Claude Code for that card in a tmux session named `trk-…` in the card's project folder and attaches it to your terminal; `trk run --resume <session id>` resumes a session the same way, and arguments after `--` go to `claude`. Add `--detached` to leave it running in the background.

In the workbench, the Terminal pane of a live tmux session attaches by itself when the card's tab is active. A session that runs in an ordinary terminal outside tmux moves into the board when its Terminal pane shows and the session is waiting for you or idle: the board stops the original Claude Code process (SIGTERM, only if it is your own `claude` process), resumes the session in tmux and attaches it. The original terminal shows Claude Code exiting. While that session is working, nothing is stopped: the pane says so and offers Move here, which stops it mid-task. If the original does not exit within five seconds, the pane falls back to Resume here (close the original first). The board terminal keeps Ctrl+Z and Ctrl+\\ (Cmd+Z and Cmd+\\ on macOS) from the session, since they would suspend or kill Claude Code, and says so in a short note; Ctrl+C and Ctrl+D still reach it. If the session's Claude Code is stopped anyway, for example by a signal from elsewhere, the pane says "The session is paused" and Continue sends it SIGCONT, after the same checks as stopping (your own `claude`, in the session's pane, not taken over by a later session). When the process in the pane exits, the pane says "The session ended" and offers Resume. Otherwise, when there is nothing to attach, the pane shows Resume when the session has ended, Start session when there is none, and Open terminal after a dropped connection. Closing the card's tab only detaches; the session keeps running. Sessions whose tmux pane disappears are marked ended within ten seconds. A tmux setting that closes the session by itself at once, such as `destroy-unattached on`, shows up as "exited as soon as it started".

Inside tmux, `trk run` switches your client to the new session when it runs on the same tmux socket; otherwise it prints the `tmux attach` command instead of nesting.

## Troubleshooting

An unexpected failure prints `trk: <first line>` and exits with 2; run with `TRK_DEBUG=1` to print the stack. Domain and usage errors, such as an unknown card, print `trk: <message>` and exit with 1.

## Known limitations

After `/clear` the new session keeps the card only when Claude Code exports `CLAUDE_PID` or the session runs in tmux; otherwise it starts without a card.

A session started outside tmux cannot be shown in the browser and in its own terminal at once: moving it into the board ends it in the original terminal. Start sessions with `trk run` when you want both, since a tmux session can be attached from a normal terminal and from the board together.

Step numbers can change when someone reorders or deletes steps on the board; `trk plan check`, `uncheck`, `edit` and `remove` echo the step they touched so an agent can notice.

## License

MIT
