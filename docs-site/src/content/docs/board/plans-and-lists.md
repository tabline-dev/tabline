---

title: Plans and lists
description: Steps and lists of a card that both Claude Code and you edit, and how your changes reach the session.
---

The plan of a card is shared between you and its sessions. A session adds steps, rewords them and checks them off through `tabline`; you do the same on the board, and your steps reach the session when you send them or, with Auto-send, as soon as it is free. Neither side overwrites the other: the history lists every change and who made it.

The Plan pane shows a card's steps and the session history. In the Plan pane, the field for a new step wraps long text and grows with it; Enter adds, Shift+Enter starts a new line. Hovering a step shows its arrow (send it), the branch icon (add a sub-step) and ⋯, a menu with Ask, Pause or Resume, Move to another list and Delete. A done step has no menu: its Ask, Move and Delete icons stand in the row itself. On a phone, tap the step first. Resting the mouse on Move to opens the other lists beside the menu, on its right (on its left when the screen ends); a click or the right arrow opens them too, and on a phone they unfold under Move to. After a delete, a toast at the bottom of its pane offers ✓ (keep it deleted) and ✕ (undo the delete) for six seconds, takes the keyboard focus on ✕ and waits while the pointer is over it. Deleting a step the session is working on interrupts it and says why; deleting one that was sent but not started tells the session without interrupting it. If it cannot be told, because it is paused or waits for your answer, the board says so. `tabline plan remove <n>` deletes a step from the command line, and deleted steps leave the plan's numbering at once.

## Lists

A card's plan can hold several lists, chosen in the list menu of the Plan pane's title bar: Main, plus any you add there, such as Bugs or Ideas. Each list numbers its own steps.

One list is the working list, marked with a dot:

- the session sees only its steps when it starts or takes the card;
- `tabline card show` prints it with one line naming the other lists;
- `tabline plan` commands act on it unless given `--list <name>`;
- Auto-send and Send open steps take from it.

A session can add a list for a new stage of its work with `tabline plan add-list "<name>"` and move to it with `tabline plan work-on "<name>"`, unless steps of the current list are queued for sending. `tabline plan add` refuses a session that types the same stage ("Stage 2: …") into several steps of one list and tells it to add a list. The other lists are yours; a single step from any of them can still be sent with its own arrow, and the message tells the session which list it is in. The buttons on a list's row in the menu make it the working one, rename it or delete it (a list with steps asks first; the last list stays). All lists, at the top of the menu, shows every list one under another; a click on a list's name there shows that list alone, and a step added there goes to the working list. Each list shows how many of its steps are in progress, how many are queued, and how many sessions finished since you last looked at it; a dot on the menu's button says there are such steps in a list not shown. A finished step counts as looked at once its row has been on screen for two seconds, when it also lights up green; the board remembers this, so reloading the page or opening another browser loses nothing. Move to in a step's ⋯ menu moves it to the end of another list. `tabline plan lists` prints the lists with their open and total steps. Step counts include every list.

## Searching steps

The magnifier in the Plan pane's title bar, or Ctrl+F (Cmd+F on a Mac) while the focus is in the Plan pane, opens a search field above the steps. Typing searches the steps and sub-steps of every list of the card, ignoring case; a number such as `70` or `4.2` also finds the steps with that number, listed first. While the field holds text, the found steps replace the list, at most 100 of them, each under the name of its list, with the match marked and done steps struck through. A click on a result, or Enter on it, closes the search, shows its list and highlights the step; Enter in the field takes the first result, and the arrow keys move between the field and the results. Escape or ✕ closes the search.

## Questions from a session

When a session asks you something with Claude Code's question dialog, the question opens at the bottom of its card, under the panes, with its Answer button always in sight. It waits there for up to 12 hours; "Answer in the terminal" hands it to the terminal instead. Once it is answered, on the card or in the terminal, the question and its answer stay with the step that was in progress: a small count on the step opens them, one line for each question, and a click on a line shows the whole question and its answer. Click the count again to hide them.

You can ask too: Ask about step opens a field under the step, and Enter types the question into the card's live session with the step it is about, asking it to answer and not to start or redo the step. The question shows at once under the step, next to the session's own, marked "You asked", with "Waiting for the session's answer" until the session replies. The closing reply of the turn that took the question becomes its answer, kept whole up to 20,000 characters. A question sent while the session is working waits in its queue, so the reply to the work in progress is not taken for its answer; the board waits for the turn that starts with the question.

A sub-step has its own question mark, next to its send arrow. The question names the sub-step and its step, and its thread stays under the sub-step; if the sub-step is deleted, the thread moves to its step.

To ask about several steps at once, select them (click one, then Shift-click or Ctrl-click others) and press the question mark in the toolbar that appears. The session gets one question that names every selected step. It shows under each of those steps, marked "You asked about steps 2, 4", and you can continue it from any of them. Steps cannot be selected this way on a phone.

Each question is a tile with its text, who asked and when, and the number of replies; open it to read the conversation, each message labelled You or Session. Once the session has answered, the field at the bottom of the tile continues the conversation in the same thread. The reply reaches the session with the earlier question and its answer, so the session knows what it follows, and its answer joins the thread: question, answer, reply, answer, oldest first. Questions the session asked you have no Reply; answer them on the card as before.

## Who did what

What a paired device adds, edits or checks carries that device's name, such as "added by Anna's Pixel"; on the device itself it reads as yours. Rename a device by clicking its name in Remote, and its earlier signatures follow. History, under the Plan pane's Sessions, lists who added, edited, checked, moved, deleted or restored steps, sub-steps, lists and notes, sent steps to the session, and started or stopped it. Deleted steps stay readable there. It starts with the version that brought it, so older changes are not listed.

## Sub-steps

A step can have sub-steps, one level deep, numbered after it: 3.1, 3.2. The branch icon on a step's row opens a field under it: Enter adds a sub-step and keeps the field open, Escape closes it. The fields that add or reword a step or a sub-step have the same microphone and paperclip as Add a step, and the session gets the path of each file under its step or sub-step. Sub-steps are checked, reworded, dragged and deleted like steps, but are not paused on their own. A step goes to the session with its sub-steps, and the session checks each one as it goes. To send only a part, use the arrow on a sub-step's row, or Send open under the list of sub-steps, which sends all the open ones at once; the session is asked to do only those, and the step shows the queued mark. The count on the step's row (`1/3`) folds and unfolds them. A step is checked separately from its sub-steps: one checked early keeps the rest open, folded, with the count in the waiting colour. From the command line: `tabline plan add "<text>" --under 3`, `tabline plan check 3.1`, and `uncheck`, `edit`, `remove` and `move 3.2 3.1` with the same numbers.

## Sending steps to a session

Two icons sit right after the Plan pane's title: the order icon switches the steps between the order they were added in and grouped by state, and Send open steps (the paper plane, shown while some step is open) is greyed out with the reason in its tooltip until a session can take it.

When the card's session is live in tmux, Send open steps types the open steps into the session as one message and presses Enter, leaving out the steps already waiting in the session's queue; the arrow on a step's row sends that step alone. A working session queues the message, and the board says so. Text you have typed at the session's prompt but not sent is not mixed in: the board sets it aside with Claude Code's own stash (Ctrl+S), sends the message, and the text comes back to the prompt. If another text is already stashed there, or Ctrl+S does not clear the prompt, the board sends nothing and asks you to send or clear the text first. The board types only into a pane that still runs the session's own Claude Code; if the pane now runs something else, it sends nothing and says why.

The step the agent is on shows a spinner instead of its checkbox: the agent marks it with `tabline plan start <n>`, which moves the spinner from any other step, or with `tabline plan start <n> --also` when it works on several steps at once; checking the step clears it. Steps you ask for in the chat, such as "do steps 21-23", are queued by the agent with `tabline plan queue 21 22 23`, so the ones it has not begun show the queued mark too. Each message also asks the agent to run `tabline plan start <n>` and `tabline plan check <n>` as it goes.

The Auto-send switch in the session settings (the gear in the card's editor tab, next to the session name) makes the board send each step you add (from the board, or with `tabline plan add` outside the card's own session) once the session is ready or idle, never while it works or asks you something, one message for the steps added within two seconds; it never interrupts a working session.

## Refreshing steps from the session

A step the session reworded carries a small "edited" mark; its tooltip says when. The circular arrows beside Send open steps, Refresh steps from the session, ask the card's live session to compare the plan with your conversation and bring it up to date with `tabline`: add missing steps, reword, check or remove the others. It is queued like Send open steps when the session is working.

## Step order

The plan's order is the order the session works in. Drag steps on the board to change it; when the Plan pane shows steps by state, a step moves only among the steps in the same state. A session that takes a step out of turn moves it first with `tabline plan move <n> <to>`, and Send open steps asks for the steps in that order. Step numbers can change when someone reorders or deletes steps; `tabline plan check`, `uncheck`, `edit`, `remove` and `move` echo the step they touched so an agent can notice.

## References

Web addresses (`https://…`) in steps, sub-steps, notes and questions are links that open in a new tab. Click the rest of the text to edit a step.

Step and note references become links: `step 3`, `step 3.2`, `steps 4-6`, `note 2` and their Russian forms (`пункт 3`, `заметка 2`) in notes, in steps and in the card's terminal. Following one brings the Plan or Notes pane into view, scrolls to the step or note and highlights it. A step's number is its position in the plan, and a note's number is the `#N` beside its date, counting from 1 for the oldest; `tabline card show` prints the same `note N`, so sessions write references the board can follow.

In the terminal, the name or path of a file the card's sessions wrote, changed or shared is a link too, also when the path is broken over several lines. A click opens the file in the preview, and the tooltip shows which folder it is in. Files that no session of the card changed, deleted files and names with spaces stay plain text.
