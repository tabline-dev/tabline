# tracker

A local task board and workbench for people who run several Claude Code sessions at once,
across different projects.

Each card holds a plan: a checklist of what is done and what is left, plus notes.
A session attaches to a card and keeps it current while it works. You edit cards
in the web UI and work in the session behind a card in an embedded terminal, next to its plan.

Status: early. Cards, plans and notes work from the command line, from Claude Code sessions and from the web workbench, and the workbench opens each card's session in a browser terminal.

## Try it

Requires Node 24, Claude Code, and tmux for terminals (`sudo apt install tmux`), plus python3, make and a C++ compiler on Linux (Xcode command line tools on macOS), because `node-pty` is built by node-gyp on install. npm 11.16 or newer enforces the install-script policy in `.npmrc` (`strict-allow-scripts`); older npm ignores it. The `node` and `trk` on the PATH that Claude Code sees must be Node 24 (with nvm: `nvm alias default 24`).

### Setup on a new machine

1.  Install `trk`:

        git clone <this repository> && cd tracker
        npm install
        npm run build
        (cd packages/cli && npm link)

2.  Add the plugin marketplace and install the plugin, which brings the hooks and the `tracker` skill:

        claude plugin marketplace add "$PWD"
        claude plugin install tracker@tracker

3.  Install the status line, so the board sees your Claude usage:

        trk statusline --install

    It prints what it writes to `settings.json` in `$CLAUDE_CONFIG_DIR` when that is set, else in `~/.claude`. The command it writes names `node` and the `trk` entry by absolute paths, so it works in shells where `trk` is not on the PATH; run it again after moving or upgrading Node. It refuses to replace a status line you already have unless you pass `--replace`.

4.  Start the board:

        trk board
Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `trk card list --all` and `trk card show <id>`.

The plugin's hooks call `trk`, which must be on the PATH that Claude Code sees (step 1 links it next to `node`); the status line does not need it.

To upgrade, stop `trk board` first, then `git pull`, run `npm install && npm run build` again and start `trk board`, and run `claude plugin update tracker@tracker` so sessions get the current hooks and skill (restart running sessions to load it). The first `trk` command or hook after the pull upgrades the database, and an older `trk` cannot read it again: a board still running from before the pull answers "The tracker database is newer than this trk; restart trk board / update trk" until you restart it. Version 0.5.0 of the plugin adds the PostToolUse, PostToolUseFailure, PermissionDenied, Interrupt and SubagentStop hooks that keep a session marked working while it or its subagents use tools, end Asking once the main agent's tool has run or was denied, and mark the turn done when you deny a permission or press Esc. They need Claude Code 2.1.335 or newer; until you update and restart, a session whose subagents work alone shows as ready or idle.

Open the board with `trk board`. It prints a link whose `#token=` part signs this browser in; the token is kept in the browser's storage for that address. The board listens only on 127.0.0.1 and every API request needs the token, so other local users and other sites cannot use the board without it. Changes made by sessions show up on the open page within a second.

## The workbench

The web page is laid out like an editor. An activity bar on the left switches between three views: Dashboard (every project at a glance, with the sessions that need you first and the ones that finished a turn under Ready), Sessions and Settings (theme, text size, terminal colors, notifications, spaces, projects, a legend of the session states, pane layout and the shortcut list).

Sessions shows one tab per card you are following. Tabs open by themselves when a session starts, starts working or asks you something, and each tab carries an indicator for its session's state:

| State   | Indicator            | Meaning                                                                                                                                                                                                                                                                      |
| ------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asking  | orange question mark | Claude needs your answer or a permission. It counts as needing you, sends a notification and shows the question. It stays until the main agent's tool runs or is denied, the turn ends or is interrupted, or you type a prompt; subagents working meanwhile do not clear it. |
| Working | green spinner        | A prompt or a tool call is in progress, including the tool calls of subagents while the main agent is silent.                                                                                                                                                                |
| Paused  | amber pause bars     | Held at the usage limit, or paused from the board.                                                                                                                                                                                                                           |
| Ready   | green check          | The turn is done and Claude asked nothing. Listed under Ready on the Dashboard; no notification.                                                                                                                                                                             |
| Idle    | grey dot             | Claude Code reported the session idle after a finished turn.                                                                                                                                                                                                                 |
| Ended   | grey dot             | The session closed.                                                                                                                                                                                                                                                          |

A card marked done shows a hollow circle whatever its session does. Drag a tab along the strip to reorder the tabs, or move the active one with Alt+Shift+Left and Alt+Shift+Right; the order is remembered. The status bar counts the sessions that need you and switches between spaces.

An open card has two panes, Card (description, plan, notes, session history) and Terminal. Drag a pane by its title bar, or use its pane menu, to put it left, right, above or below the other; drag the separator to resize; maximize either pane. The layout is remembered.

In the Card pane, the fields for a new step or note wrap long text and grow with it; Enter adds, Shift+Enter starts a new line. Hover a step or note to delete it; the toast that follows, at the bottom of the Card pane, offers ✓ (keep it deleted) and ✕ (undo the delete) for six seconds, takes the keyboard focus on ✕ and waits while the pointer is over it. `trk plan remove <n>` deletes a step from the command line, and deleted steps leave the plan's numbering at once.

When the card's session is live in tmux, Send open steps next to the Plan heading types the open steps into the session as one message and presses Enter; the arrow on a step's row sends that step alone. A working session queues the message, and the board says so. The board types only into a pane that still runs the session's own Claude Code; if the pane now runs something else, it sends nothing and says why. The step the agent is on shows a spinner instead of its checkbox: the agent marks it with `trk plan start <n>`, and checking the step clears it. Each message also asks the agent to run `trk plan start <n>` and `trk plan check <n>` as it goes. The Auto-send switch in the session settings (the gear in the Terminal pane's title bar) makes the board send each step you add (from the board, or with `trk plan add` outside the card's own session) once the session is ready or idle, never while it works or asks you something, one message for the steps added within two seconds; it never interrupts a working session.

Press Ctrl+K (Cmd+K on macOS) to open the card picker: type to find a card, create one, switch space, add a project or toggle notifications. The `+` button after the tabs lists the live sessions not already open, including those started without a card, as a folder tree like a file picker: each session sits under its project folder with its name and the time since its last activity, folders that hold only one folder are merged into one row, and folders start closed once there are 30 sessions or more. Up and Down move, Right and Left open and close folders, Enter opens a session, and typing filters the tree. The name is the card's title, else the session's own Claude Code title (the one `/rename` sets, or the one Claude Code generates), else the first line of its last reply. Choosing a session without a card makes a card for it, named the same way, and opens it. Check "All sessions on this machine" to add every Claude Code session recorded under `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`), ended ones included, placed by the folder it ran in; the board reads only the start and the end of each transcript and remembers what it read. Choosing one of those makes a card for it in the project of its folder, adding the project if it is new, and resumes it in tmux with `claude --resume`, unless a copy of it already runs. New session, at the top of that list, asks for a folder and a session name, adds the folder as a project if it is new, makes a card with that name and starts Claude Code for it in tmux. The agent in that session learns about its new card with your next prompt: when a session's card changed since its context was last given, the prompt hook hands it the card the way session start does. Alt+1 to Alt+9 jump to a tab, Alt+W closes the active tab and Alt+N opens the next card that needs you. Settings lists all shortcuts.

On Linux with GNOME Terminal, the embedded terminal takes the colours, font and cursor of your default GNOME Terminal profile. Choose Tracker under Settings → Terminal colors for the board's own look. When the program in the terminal follows the mouse, as Claude Code does, the wheel and the touchpad scroll it by one line per text line of movement, without the damping xterm.js applies; Settings → Terminal scroll speed makes that slower or faster.

Desktop notifications are off by default. Turn them on with the bell in the status bar or in Settings, and the browser tells you when a session asks you something while you are in another window. A session that simply finished its turn does not notify.

### Spaces

A space is your own grouping of folders, such as "Work" or "Home". A card or session belongs to a space when its project folder is one of the space's folders or inside one; folders may overlap, so a session can show in two spaces. The status bar menu lists All spaces and every space, and remembers your choice in this browser. Inside a space the Dashboard, the Sessions view, the `+` list (All sessions on this machine too), Ctrl+K and the status bar counts show only that space's cards and sessions; tabs from other spaces stay open but dimmed. New session in a space starts in its first folder and suggests its folders; a folder outside the space still works, with a note that the session will not show in it. Manage spaces in Settings, or from the command line with `trk space list`, `trk space add <name> <folder>...` and `trk space remove <name>`. A folder must be an absolute path to an existing directory on the board's machine; `~` stands for the home folder. Removing a space removes no cards or sessions.

## Usage and pausing at a limit

Claude Code reports the plan's usage only to its status line command, so `trk statusline` is that command (step 3 above). It prints `5h 23% · 7d 41%` for the 5-hour and 7-day windows, plus `· paused` when the session is paused, and records the latest usage for the board. The status bar shows the same numbers with the reset times in the tooltip, and the Dashboard shows both windows as bars. Usage older than ten minutes is shown muted, "as of" the time it was seen. Usage appears only for subscription plans and after the first reply of a session.

The gear in a card's Terminal pane opens the session settings: Auto-send, "Pause when usage reaches N%" (off by default, 50 to 100) and Pause now. With a threshold set, once either window reaches it, the hooks deny the agent's next tool call and block new prompts with a message that names the usage and the reset time, and the session shows as paused: an amber pause icon in its tab, the `+` list, the Dashboard and the status bar, and on the step it was working on. The board checks paused sessions every 30 seconds and, once the window has reset, types "The usage limit has reset. Continue where you left off." into the session's pane, with the same checks as sending steps. The Terminal pane shows "Paused until HH:MM (usage)" with Resume now, which refuses while usage is still at the threshold; raise or turn off the threshold to go on anyway.

`trk session resume [--card <id>]` lifts a pause of either kind from the command line, for the card's live session or, without `--card`, for the session it runs in. It types nothing into the session, so the agent goes on with your next prompt. While usage is still at or over the threshold it refuses a usage pause unless you add `--force`; then the hooks leave the session alone until that window resets. Pause now presses Escape in the session to interrupt it and marks it paused. While it is paused by hand, the hooks deny the agent's tool calls, so it cannot go on working after Escape; a prompt you type into the session lifts the pause and goes through, and Resume now on the board lifts it by typing "Continue where you left off.". A usage pause also blocks prompts you type, and tells you when the board resumes the session and how to go on now. Usage figures come from whichever session's status line ran last, so the board keeps each window's newest reading: a later reset time wins, and within one window the higher percent wins. A session pauses until the latest reset among the windows that reached the threshold. Sending steps is disabled while the session is paused.

## Sessions in tmux

`trk run --card <id>` starts Claude Code for that card in a tmux session named `trk-…` in the card's project folder and attaches it to your terminal; `trk run --resume <session id>` resumes a session the same way, and arguments after `--` go to `claude`. Add `--detached` to leave it running in the background.

The tracker remembers the arguments after `--` for each session it launches (for example `trk run -- --channels plugin:telegram@claude-plugins-official`), never the `--resume` it adds itself. Resume and Move on the board, and `trk run --resume <session id>` without `--`, start the session again with the same arguments; `trk run --resume <session id> -- <args>` uses the arguments given instead, and a bare `--` starts it with none. Sessions started before this have no remembered arguments and resume with none. When the board moves a session started in a plain terminal, it reads the original Claude Code's arguments on Linux and keeps them only if every one is a flag it knows (`--channels`, `--model`, `--permission-mode`, `--add-dir`, `--settings`, `--mcp-config`, `--append-system-prompt`, `--fallback-model`, `--dangerously-skip-permissions`, `--verbose`; resume and session flags are dropped); with anything else, such as a prompt, it moves the session with no flags. `trk run --resume` starts the session in the folder it last ran in, like Resume on the board.

In the workbench, the Terminal pane of a live tmux session attaches by itself when the card's tab is active. A session that runs in an ordinary terminal outside tmux moves into the board when its Terminal pane shows and the session is ready or idle: the board stops the original Claude Code process (SIGTERM, only if it is your own `claude` process), resumes the session in tmux and attaches it. The original terminal shows Claude Code exiting. While that session is working or asking you something, nothing is stopped: the pane says so and offers Move here, which stops it mid-task. If the original does not exit within five seconds, the pane falls back to Resume here (close the original first). The board terminal keeps Ctrl+Z, Ctrl+\\ and Ctrl+4, which terminals send as Ctrl+\\ (Cmd+Z and Cmd+\\ on macOS), from the session, since they would suspend or kill Claude Code, and says so in a short note; Ctrl+C and Ctrl+D still reach it. If the session's Claude Code is stopped anyway, for example by a signal from elsewhere, the pane says "Claude Code is stopped" and Continue sends it SIGCONT, after the same checks as stopping (your own `claude`, in the session's pane, not taken over by a later session). Typing `/exit` or `/quit` at Claude Code's prompt in the board terminal does not close the session: the board keeps that Enter back and says "Closing the session from the board is off; use End session in the session settings". It follows the line as you type it and only holds back an Enter whose line is `/exit` or `/quit`, or the start of either from three characters (`/ex`, `/exi`, `/qu`, `/qui`), since Claude Code's command menu completes those to the command; Escape keeps the line, and after a paste, an arrow key or Tab it stops following until the next line you submit, so then the command goes through. To end a session on purpose, use End session in the session settings, which asks first, then presses Ctrl+C in the session's pane to clear the prompt (it also stops a turn in progress) and types `/exit`, after the same checks as sending steps. Sessions the board starts, and those `trk run --detached` starts, keep their tmux pane when Claude Code exits (`remain-on-exit on`, set on that `trk-…` session only; a `trk run` in the foreground returns you to your shell as before), so if it exits anyway, for example after Ctrl+D twice or a crash, nothing is lost. When the process in the pane exits, the pane says "The session ended" and offers Resume, which starts the session again with its remembered arguments and then closes the dead pane. The board also closes a `trk-…` session whose panes have all been dead for ten minutes with no client attached, on the tmux sockets its sessions were seen on; Resume still works afterwards. Otherwise, when there is nothing to attach, the pane shows Resume when the session has ended, Start session when there is none, and Open terminal after a dropped connection. Closing the card's tab only detaches; the session keeps running. Sessions whose tmux pane disappears are marked ended within ten seconds. A tmux setting that closes the session by itself at once, such as `destroy-unattached on`, shows up as "exited as soon as it started".

Inside tmux, `trk run` switches your client to the new session when it runs on the same tmux socket; otherwise it prints the `tmux attach` command instead of nesting.

## Remote access

A relay lets a phone or another computer reach the board while `trk board` keeps running on your machine behind NAT: the board opens an outgoing tunnel to the relay (`packages/relay`, run behind nginx with TLS), and the relay forwards browser traffic through it. `trk remote connect https://your-relay` asks for the relay's enrollment secret (or reads it from `--secret-file <path>`), creates a key pair for this board, registers the public key with the relay and keeps the pair in `~/.tracker/remote.json`, readable only by you. From then on `trk board` keeps the tunnel open and reconnects by itself; Settings → Remote access shows the relay, the tunnel state and a switch to turn it off and on. `trk remote status` shows the relay and the switch, and `trk remote disconnect` forgets the relay; a running board closes its tunnel within a few seconds. Requests through the relay never accept the board token.

To use the board from a phone, open Settings → Remote access on the board's own machine and press "Add a device". It shows a QR code and the link `https://<relay>/pair#<code>`; the code works once and only for five minutes, and a board restart voids it. Scan it, check the device name the page suggests ("iPhone Safari") and press Pair: the phone gets its own device token, keeps it where the browser keeps the board token, and opens the board. Only the pair page and the board's own files load through the relay without a device token; every API call, the change feed and terminals need one. The device list under "Add a device" shows each device with when it was paired and last seen, and Revoke cuts a device off at once, closing its open change feed and terminals; the phone then says "This device is not paired with the board any more". Turning remote access on and off, pairing and the device list work only on the board's own machine, never through the relay.

### Deploying a relay

`deploy/relay/install.sh HOST DOMAIN` installs a relay on a Debian or Ubuntu server you reach as root over SSH (add `--key <ssh key>` for a specific key). The server needs nginx, certbot, curl and openssl; it does not need Node. Point DOMAIN's DNS at the server first. Run the script from the repository root after `npm install`. It packs `packages/relay` with its runtime dependency (`ws`), sends it over SSH, then sends one script that the server stores in a private temporary file before running it, so no command in it can read the rest of the script as input. The script:

- creates the system user `tracker-relay` (no login shell, no home);
- downloads the official Node 24 linux-x64 build into `/opt/tracker-relay`, checked against nodejs.org's SHASUMS256.txt, only when that version is not there yet;
- unpacks the relay into a new folder under `/opt/tracker-relay/releases` and switches the `/opt/tracker-relay/app` link to it in one rename;
- keeps relay state in `/var/lib/tracker-relay` (0700, owned by the relay user);
- writes `/etc/tracker-relay/env` (0600, root), with an enrollment secret generated on the first install and kept on every later one;
- installs `tracker-relay.service`, which runs as the relay user with a read-only system, private /tmp, no access to /home and 256 MB of memory at most. The relay's buffers are sized to fit: 512 KiB per stream toward a slow browser and 8 MiB toward the board by default, which `RELAY_STREAM_BUFFER_BYTES` and `RELAY_TUNNEL_BUFFER_BYTES` in `/etc/tracker-relay/env` can change;
- adds one nginx site, `/etc/nginx/sites-available/tracker-relay.conf`, linked from `sites-enabled`. Port 80 answers the ACME challenge and redirects to HTTPS. HTTPS proxies everything, WebSockets included, to the relay on 127.0.0.1:4600, and sends `Strict-Transport-Security` for a year. Its access log (`/var/log/nginx/tracker-relay.access.log`) records only the path, never the query string, because device tokens travel in `?token=`. Its error log records only critical errors, since nginx's error lines quote the whole request.

`nginx -t` runs before every nginx reload. If nginx refuses the new site, the script puts back the previous version (or removes the new file) and stops without reloading. The certificate comes from `certbot certonly --webroot` with the webroot `/var/www/tracker-relay-acme`, for DOMAIN alone, and only when DOMAIN has no certificate yet. `certonly` never edits nginx configuration, so other sites stay as they are. The script also refuses to run if another enabled site already serves DOMAIN. At the end it waits for the relay's health check on the loopback and over HTTPS, prints the enrollment secret (on the first install only; later runs say where it is kept) and the next command for your machine: `trk remote connect https://DOMAIN`. `--dry-run` prints every remote command and file without connecting.

To update a relay, run `install.sh` again: it installs the new release, keeps the settings, the secret and the enrolled board, and restarts the service. `deploy/relay/uninstall.sh HOST` removes the service, the nginx site, `/opt/tracker-relay` and the relay user. It keeps `/var/lib/tracker-relay`, `/etc/tracker-relay`, the ACME webroot `/var/www/tracker-relay-acme` and the certificate, so the certificate keeps renewing. With `--purge` it removes those too, along with the relay's nginx logs.

## Troubleshooting

An unexpected failure prints `trk: <first line>` and exits with 2; run with `TRK_DEBUG=1` to print the stack. Domain and usage errors, such as an unknown card, print `trk: <message>` and exit with 1.

## Known limitations

The board checks which program runs in a session's pane before it types into it, signals it or resumes it. On Linux it reads `/proc`; elsewhere, as on macOS, it reads `ps`, which gives no process environment and splits command lines at spaces, so a `claude` installed under a path with spaces is not recognised and sessions started from the board are not found by their card. When neither works, the board refuses with "The board cannot check which program runs in the session pane" instead of guessing.

After `/clear` the new session keeps the card only when Claude Code exports `CLAUDE_PID` or the session runs in tmux; otherwise it starts without a card.

A session started outside tmux cannot be shown in the browser and in its own terminal at once: moving it into the board ends it in the original terminal. Start sessions with `trk run` when you want both, since a tmux session can be attached from a normal terminal and from the board together.

The plan's order is the order the session works in. Drag steps on the board to change it; when the Card pane shows steps by state, a step moves only among the steps in the same state; a session that takes a step out of turn moves it first with `trk plan move <n> <to>`, and Send open steps asks for the steps in that order. Step numbers can change when someone reorders or deletes steps; `trk plan check`, `uncheck`, `edit`, `remove` and `move` echo the step they touched so an agent can notice.

## License

MIT
