---

title: Notes and files
description: Notes, attachments, dictation and the Files pane.
---

## Notes

In the Notes pane, the field for a new note wraps long text and grows with it; Enter adds, Shift+Enter starts a new line. Hover a note to delete it; the same undo toast as for steps follows. A note's number is the `#N` beside its date. From the command line, `tabline note "<text>"` adds one.

## Attachments

Next to the new step and new note fields, the paperclip attaches files; you can also paste them or drop them on the field. A step or note takes up to 10 files of at most 25 MB each, and a step with files and no text is named after them. Images show as thumbnails that open in the board's viewer, where you can zoom and download them, and other files as chips that download them.

The board keeps the files in `~/.tabline/attachments/<card id>/` (under `$TABLINE_HOME` when that is set), readable only by you, and gives sessions their absolute paths: `tabline card show` and the messages that send steps list them as `attachment: <path>` lines, and the session reads them from there. Files you attached but never added are removed the first time the board starts after they are a day old; deleting a step or note keeps its files.

## Dictation

The microphone beside the paperclip dictates into the field, in browsers that offer speech recognition. Settings → Dictation language chooses the language (the browser's own by default). Chrome and Edge send the audio to their speech service, so what you dictate leaves your machine; Safari may recognise it on the device. The words show in the field as you speak, and Add saves what the field shows.

## The Files pane

The Files pane lists the files the card's session created or changed with Claude Code's Write, Edit, MultiEdit and NotebookEdit tools, newest change first, with the folder (relative to the session's folder when inside it), size and age of each. Clicking a file previews it: Markdown, HTML, CSV and TSV tables, JSON, Word documents, images and PDFs are shown rendered, other text as it is, and the `</>` button (Source) switches a rendered file to its text. The copy button puts the file's text on the clipboard, or the picture itself for an image; a PDF has none. An HTML page opens without running its scripts or loading anything from the network, so a page that draws itself with scripts has to be opened in your browser. An image zooms inside the window with the wheel, a pinch, a double click or the buttons in its corner, and moves by dragging. The down arrow on the row downloads the file. On the board's own machine, the arrow leaving a box, and Open in the preview, open the file itself in the program your system uses for it, an HTML page in your browser for example. Open is missing on a paired device and on a machine without a desktop, and it refuses files the system would run instead of show, such as `.desktop` or `.exe`. Files made by shell commands are not tracked.

A session offers a file on purpose with `tabline share <path> ["<title>"]`, any file it can read, inside its folder or not. The file is marked "Shared as <title>" in Files, the card gets a note whose title is a link that downloads it, and if the session has its own Telegram bot, the bot sends the file to you as a document with the title as caption (a file over 50 MB, the most a bot can send, gets a message saying so instead). The session is told to write the file's name in every reply that asks you to open it, so in the terminal you can click the name; `tabline card show` prints the path beside the note for that. `tabline share --list` prints the session's files; a session with a bot is told to answer `/files` in Telegram with that list and send the file you pick.

Downloads go through the board itself, so they work the same on the board's machine and on a paired device through [remote access](/remote/phone-and-relay/); a device downloads only the files of sessions it may see.
