---

title: Install
description: Requirements and the two ways to install Tabline.
---

## Requirements

- Node 24.
- Claude Code.
- tmux for terminals (`sudo apt install tmux`).
- On Linux, python3, make and a C++ compiler (Xcode command line tools on macOS), because `node-pty` is built by node-gyp on install.

npm 11.16 or newer enforces the install-script policy in `.npmrc` (`strict-allow-scripts`); older npm ignores it.

The `node` and `trk` on the PATH that Claude Code sees must be Node 24. With nvm, run `nvm alias default 24`.

## Install from npm

The released package puts `trk` (and the same command as `tabline`) on the PATH and carries the plugin:

```sh
npm install -g tabline
tabline board
```

## Install from source

```sh
git clone https://github.com/tabline-dev/tabline && cd tabline
npm install
npm run build
(cd packages/cli && npm link)
```

Continue with [Your first board](/getting-started/first-board/) or the full [setup on a new machine](/getting-started/new-machine/), which also installs the plugin and the status line.
