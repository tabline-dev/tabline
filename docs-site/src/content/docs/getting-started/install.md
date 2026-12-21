---

title: Install
description: Requirements and the two ways to install Tabline, the board for Claude Code sessions.
---

## Requirements

- Linux with glibc, macOS, or Windows through WSL 2. We have not tested WSL 2 yet: it should work like Linux, and we want to hear if it does not. WSL 1 does not work: Node 24 does not start there. `wsl -l -v` in PowerShell shows the version, `wsl --set-version Ubuntu 2` changes it.
- Node 24.
- Claude Code.
- tmux for terminals; the first run offers to install it.
- Only for a source checkout, for Linux on arm64 and for Linux older than Ubuntu 22.04 or Debian 12: python3, make and a C++ compiler, because `node-pty` is then compiled on install.

npm 11.16 or newer enforces the install-script policy in `.npmrc` (`strict-allow-scripts`); older npm ignores it.

The `node` and `tabline` on the PATH that Claude Code sees must be Node 24. With nvm, run `nvm alias default 24`.

## Install from npm

```sh
npm i -g @tabline-dev/tabline && tabline
```

On the first run `tabline` checks what is missing, shows it in one list and asks once. It can install tmux (`apt-get`, `dnf` or `pacman` with `sudo`, or Homebrew on a Mac), add the Claude Code plugin with the hooks and the `tracker` skill, and add the status line through which the board sees your usage. It keeps a status line you already have. Then it starts the board and opens it in your browser by a link that works once. If the board already runs, it only opens the page. After a refusal it does not ask again; `tabline setup` does. Without a terminal to ask in, it prints the commands instead.

The package puts one command, `tabline`, on the PATH. Alone it starts the board; `tabline --help` lists the rest.

## Install from source

```sh
git clone https://github.com/tabline-dev/tabline && cd tabline
npm install
npm run build
(cd packages/cli && npm link)
```

Continue with [Your first board](/getting-started/first-board/) or, for a source checkout, with [setup by hand](/getting-started/new-machine/).
