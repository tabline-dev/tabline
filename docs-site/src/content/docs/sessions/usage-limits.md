---

title: Usage and pausing at a limit
description: How the board reads Claude usage and pauses sessions at a threshold.
---

Claude Code reports the plan's usage only to its status line command, so `trk statusline` is that command (installed in [step 3 of the setup](/getting-started/new-machine/)). It prints `5h 23% · 7d 41%` for the 5-hour and 7-day windows, plus `· paused` when the session is paused, and records the latest usage for the board.

On a desktop the status bar shows the same numbers; click them to see both windows as bars with their reset times. On a phone the status bar has no room for them, so the Sessions view shows the same line at its top; tap it to see the bars. Usage older than ten minutes is shown muted, "as of" the time it was seen. Usage appears only for subscription plans and after the first reply of a session.

## Pausing at a threshold

The gear in a card's Terminal pane opens the session settings: Auto-send, "Pause when usage reaches N%" (off by default, 50 to 100) and Pause now.

With a threshold set, once either window reaches it, the hooks deny the agent's next tool call and block new prompts with a message that names the usage and the reset time, and the session shows as paused: an amber pause icon in its tab, the `+` list and the status bar, and on the step it was working on.

The board checks paused sessions every 30 seconds and, once the window has reset, types "The usage limit has reset. Continue where you left off." into the session's pane, with the same checks as sending steps. The Terminal pane shows "Paused until HH:MM (usage)" with Resume now, which refuses while usage is still at the threshold; raise or turn off the threshold to go on anyway.

## Resuming from the command line

`trk session resume [--card <id>]` lifts a pause of either kind from the command line, for the card's live session or, without `--card`, for the session it runs in. It types nothing into the session, so the agent goes on with your next prompt. While usage is still at or over the threshold it refuses a usage pause unless you add `--force`; then the hooks leave the session alone until that window resets.

## Pausing by hand

Pause now presses Escape in the session to interrupt it and marks it paused. While it is paused by hand, the hooks deny the agent's tool calls, so it cannot go on working after Escape; a prompt you type into the session lifts the pause and goes through, and Resume now on the board lifts it by typing "Continue where you left off.". A usage pause also blocks prompts you type, and tells you when the board resumes the session and how to go on now.

Usage figures come from whichever session's status line ran last, so the board keeps each window's newest reading: a later reset time wins, and within one window the higher percent wins. A session pauses until the latest reset among the windows that reached the threshold. Sending steps is disabled while the session is paused.
