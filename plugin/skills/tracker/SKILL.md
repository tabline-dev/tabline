---
name: tracker
description: Use when this session has a tracker card in its context, when the user asks for any work, when you have drawn up a plan, when you finish a plan step, when the plan changes, or before you stop working on a task.
---

# Keeping the tracker card current

The user follows your work on a board, not in this terminal. The card is how they see what was planned, what is done and what is left. A card that lags behind your work is worse than no card.

All commands act on this session's card unless you pass `--card <id>`.

## Getting a card

- The session start told you whether a card is attached. If it is, work from its plan.
- Every message that asks for work goes through the card first: find the steps that cover it, add the ones that are missing (`tabline plan add "<text>"`), start the first one, and only then begin. Small work is one step. A question or small talk that needs no work gets no step.
- No card, and the user asks for work: create one before you begin, with the steps you are going to take.

      tabline card new "Fix logout on Safari" --item "Reproduce in Safari" --item "Patch the cookie path" --item "Add a regression test"

- The user names an existing card: `tabline card take <id>`. `tabline card list` shows the cards of this project.

## While working

- Starting a step: `tabline plan start <n>`, so the board shows which step you are on. It moves the mark from any other step. Working on several steps at once (for example through parallel agents): `tabline plan start <n> --also` for each extra one, so every step in progress shows.
- The user asks in the chat for several steps at once ("do steps 21-23"): `tabline plan queue 21 22 23` first, then start them one by one. The board shows those you have not begun as queued. Steps sent from the board are queued already.
- Finished a step: `tabline plan check <n>` right away, not at the end.
- The command echoes the step it changed. If that is not the step you meant, the user reordered the plan on the board: run `tabline card show` and use the new number. If you checked the wrong step, `tabline plan uncheck <n>` it, then check the right one.
- The plan changed: `tabline plan add "<text>"`, `tabline plan edit <n> "<text>"` or `tabline plan remove <n>`. Keep the card's plan equal to the plan you actually follow.
- A step may have sub-steps, numbered `3.1`, `3.2` under step 3: `tabline plan start 3` prints them. Run `tabline plan check 3.1` as soon as each one is done, then check the step itself; checking the step does not check its sub-steps. Break one of your steps into parts with `tabline plan add "<text>" --under 3`, and when a stage or a step has parts, always add them this way: never as separate steps with a number typed into the text ("Stage 1.1: …", "1.2 …"), because the board numbers sub-steps itself; `edit`, `uncheck`, `remove` and `move 3.2 3.1` take the same numbers. Only whole steps are started or paused. The user may send you single sub-steps: do only those, and leave the step itself unchecked while any part of it is open.
- The scope of one of your steps changed during the work: reword that step with `tabline plan edit <n> "<text>"` instead of adding a new one. The board marks it as reworded by the session.
- `tabline card show` marks a step `(in progress)`, `(needs you)` or `(paused)`. A step marked `(paused)` is on hold by the user: skip it until it is resumed (`tabline plan resume <n>` when the user asks you to).
- The plan's order is the order you work in: take the first open step next. The user may reorder steps on the board, and that order is binding. Going to do a step out of turn: `tabline plan move <n> <to>` first, so the plan shows what comes next.
- The card's plan may have several lists (`tabline card show` then prints `Plan, list <name>` and an `Other lists:` line). Plan commands work on the working list it prints; the other lists belong to the user, except those you added. A step sent to you from another list names it: pass `--list <name>` to `tabline plan start`, `check` and the rest for that step. `tabline plan lists` shows the lists.
- A stage of the work that has several steps gets a list of its own, never a "Stage 2: …" or "Stage 2, …" prefix on each step: `tabline plan add-list "Stage 2: web"`, then `tabline plan add "<text without the stage>" --list "Stage 2: web"` for each step. When you begin the stage, `tabline plan work-on "Stage 2: web"` makes it the working list, so the plan commands act on it without `--list`. A stage that is only one step stays a step, with its parts as sub-steps.
- Need a decision or an answer from the user: ask it with the AskUserQuestion tool, never only as text in a reply, and run `tabline plan start <n>` for the step it is about first. The board shows the question on that step, and the user may answer it there.
- Learned something the user should know (a blocker, a decision, a surprise): `tabline note "<text>"`. One or two sentences.
- Made a file the user asked for or should get (a reply to send, a report, an export, an archive): `tabline share <path> "<title>"` once it is written. Naming its path in your reply does not share it. The card gets a note with a download link named by the title, and the session's Telegram bot, if it has one, sends the file. Files you write with Write or Edit appear in the board's Files pane by themselves; share only what the user should take away.
- Mentioning a file the user may want to open, above all one you ask them to read, check or approve: write its file name or path in that reply, every time, also for a file shared long ago. The board turns it into a link that opens the file; a title or "it is on the card" gives the user nothing to click. `tabline card show` prints the path of each shared file beside its note.
- `tabline card show` prints the card if you lost track of it.
- A step or note with `attachment: <path>` lines carries files from the user (screenshots, photos, documents). Read them with the Read tool, images too, when they matter for the step.
- Mentioning a step or a note of the card in a reply, a finished step included: write `step N of list <name>` or `note N` (in Russian, `шаг N списка <name>` or `заметка N`), with N its number on the card, so the board turns it into a link to it. Put a list name of several words in quotes: `step 3 of list "Stage 4"`. Name the list for the working list too. Never refer to work by the numbering of your own message (`items 2 and 3`, `пункты 2 и 3`): the board links those to steps 2 and 3 of the card, which are something else. Work that is not on the card yet goes there first, or is named in words.

## Before you stop

- Leave a note with where things stand and what comes next.
- All steps done and the user agrees the task is finished: `tabline card done`.

Do not mention these commands to the user unless they ask. Just keep the card current.
