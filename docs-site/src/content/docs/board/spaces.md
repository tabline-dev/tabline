---

title: Spaces
description: Group project folders into spaces such as Work or Home.
---

A space is your own grouping of folders, such as "Work" or "Home". A card or session belongs to a space when its project folder is one of the space's folders or inside one; folders may overlap, so a session can show in two spaces.

The status bar menu lists All spaces and every space, and remembers your choice in this browser. Inside a space the Sessions view, the `+` list (All sessions on this machine too), Ctrl+K and the status bar counts show only that space's cards and sessions; tabs from other spaces stay open but hidden, and come back in their order, with the tab last active there, when you return to their space.

Opening a card from another space, from a notification for example, switches to its space, or to All spaces when no space holds it. New session in a space starts in its first folder and suggests its folders; a folder outside the space still works, with a note that the session will not show in it.

## Managing spaces

Manage spaces in Settings, or from the command line:

```sh
tabline space list
tabline space add <name> <folder>...
tabline space remove <name>
```

In Settings and the New space form a folder is chosen with a folder picker: the folders of recent sessions, a tree of the board's machine that starts in your home folder (Show hidden lists dot folders), and a path field that completes what you type. New folder makes one on the spot. On the command line a folder must be an absolute path to an existing directory on the board's machine; `~` stands for the home folder. Removing a space removes no cards or sessions.
