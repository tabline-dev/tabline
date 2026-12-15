---

title: The workbench
description: Views, session tabs and states, panes, the card picker and notifications.
---

The web page is laid out like an editor. An activity bar on the left switches between four views:

- **Sessions**
- **Remote**: remote access, your own relay server and Telegram, with a one-line summary of what is on.
- **Settings**: theme, text size, terminal colors, notifications, spaces, projects, a legend of the session states, pane layout and the shortcut list.
- **Profile**: the plans and their waitlists. See [Profile](/board/profile/).

## Session tabs and states

Sessions shows one tab per card you are following. Tabs open by themselves when a session starts, starts working or asks you something, and each tab carries an indicator for its session's state:

| State   | Indicator            | Meaning                                                                                                                                                                                                                                                                      |
| ------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asking  | orange question mark | Claude needs your answer or a permission. It counts as needing you, sends a notification and shows the question. It stays until the main agent's tool runs or is denied, the turn ends or is interrupted, or you type a prompt; subagents working meanwhile do not clear it. |
| Working | green spinner        | A prompt or a tool call is in progress, including the tool calls of subagents while the main agent is silent. Also a finished turn whose agents still work in the background: the number beside the spinner says how many.                                                   |
| Paused  | amber pause bars     | Held at the usage limit, or paused from the board.                                                                                                                                                                                                                           |
| Ready   | green check          | The turn is done and Claude asked nothing. No notification.                                                                                                                                                                                                                  |
| Idle    | grey dot             | Claude Code reported the session idle after a finished turn.                                                                                                                                                                                                                 |
| Ended   | grey dot             | The session closed.                                                                                                                                                                                                                                                          |

A card marked done shows a hollow circle whatever its session does. Drag a tab along the strip to reorder the tabs, or move the active one with Alt+Shift+Left and Alt+Shift+Right; the order is remembered. The status bar counts the sessions that need you and switches between [spaces](/board/spaces/).

## Panes

An open card has four panes: Plan (the steps and the session history), Notes, Files and Terminal. On a phone the board shows one pane at a time and switches between them with icons above it. The board does not show the card's description; `trk` and the API still keep it.

Drag a pane by its title bar, or use its pane menu, to put it left, right, above or below another; drag a separator to resize; maximize any pane. The layout is remembered.

See [Plans and lists](/board/plans-and-lists/) for the Plan pane and [Notes and files](/board/notes-and-files/) for Notes and Files. The Terminal pane is covered under [Sessions in tmux](/sessions/tmux/).

## Card picker and the + list

Press Ctrl+K (Cmd+K on macOS) to open the card picker: type to find a card, create one, switch space, add a project or toggle notifications.

The `+` button after the tabs lists the live sessions not already open, including those started without a card, as a folder tree like a file picker: each session sits under its project folder with its name and the time since its last activity, folders that hold only one folder are merged into one row, and folders start closed once there are 30 sessions or more. Up and Down move, Right and Left open and close folders, Enter opens a session, and typing filters the tree. The name is the card's title, else the session's own Claude Code title (the one `/rename` sets, or the one Claude Code generates), else the first line of its last reply. Choosing a session without a card makes a card for it, named the same way, and opens it.

Check "All sessions on this machine" to add every Claude Code session recorded under `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`), ended ones included, placed by the folder it ran in; the board reads only the start and the end of each transcript and remembers what it read. Choosing one of those makes a card for it in the project of its folder, adding the project if it is new, and resumes it in tmux with `claude --resume`, unless a copy of it already runs.

The Explorer on the left (Alt+E) lists the open tabs under their folders. Its layers button, Show all sessions, adds the running sessions without a tab and every past session of this machine, and clicking a past one resumes it as above; devices with limited access see only the running ones. The button's choice is remembered in this browser.

New session, at the top of that list, asks for a folder and a session name, adds the folder as a project if it is new, makes a card with that name and starts Claude Code for it in tmux. The agent in that session learns about its new card with your next prompt: when a session's card changed since its context was last given, the prompt hook hands it the card the way session start does. With every prompt the hook also reminds the agent, in a few lines, to put the work on the card before starting it: make a card when the session has none, write the plan when the card has no steps, or find or add the step the prompt is about. Plain questions need no step, and messages the board sends about a step get no reminder about the plan. The hook also reminds the agent to share a file you asked for with `trk share`, so it shows as shared in Files; if its closing reply still names a document it wrote and has not shared, the stop hook holds it once for that file and asks again. Every place that asks for a folder (New session, New space, Add project, the folders of a space and of a limited device) opens the same window: a folder tree you open by clicking, suggested and recent folders beside it, and a path field that offers matching folders as you type, where Tab completes the first one and Enter opens it. New folder makes a folder inside the chosen one.

Alt+1 to Alt+9 jump to a tab, Alt+W closes the active tab and Alt+N opens the next card that needs you. Settings lists all shortcuts.

## Terminal look

On Linux with GNOME Terminal, the embedded terminal takes the colours, font and cursor of your default GNOME Terminal profile. Choose Tabline under Settings → Terminal colors for the board's own look.

When the program in the terminal follows the mouse, as Claude Code does, the wheel and the touchpad scroll it by one line per text line of movement, without the damping xterm.js applies; Settings → Terminal scroll speed makes that slower or faster. On a phone or tablet, swiping a finger up or down over the terminal scrolls it the same way: the program gets the same wheel steps, and a program that does not follow the mouse gets the arrow keys xterm.js sends for the wheel. A short tap still focuses the terminal and opens the keyboard, and two fingers are left to the browser.

## Notifications

Desktop notifications are off by default. Turn them on with the bell in the status bar or in Settings, and the browser tells you when a session asks you something while you are in another window. A session that simply finished its turn does not notify.
