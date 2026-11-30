# tracker

A local task board for people who run several Claude Code sessions at once,
across different projects.

Each card holds a plan: a checklist of what is done and what is left, plus notes.
A session attaches to a card and keeps it current while it works. You edit cards
in the web UI and open the session behind a card in an embedded terminal.

Status: early. Cards, plans and notes work from the command line, from Claude Code sessions and from the web board, and the board opens each card's session in a browser terminal.

## Try it

Requires Node 24, Claude Code, and tmux for terminals (`sudo apt install tmux`), plus python3, make and a C++ compiler on Linux (Xcode command line tools on macOS), because `node-pty` is built by node-gyp on install. npm 11.16 or newer enforces the install-script policy in `.npmrc` (`strict-allow-scripts`); older npm ignores it. The `node` and `trk` on the PATH that Claude Code sees must be Node 24 (with nvm: `nvm alias default 24`).

    git clone <this repository> && cd tracker
    npm install
    npm run build
    (cd packages/cli && npm link)
    claude plugin marketplace add "$PWD"
    claude plugin install tracker@tracker

Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `trk card list --all` and `trk card show <id>`.

After `git pull`, run `npm install && npm run build` again, otherwise `trk board` serves the old board.

Open the board with `trk board`. It prints a link whose `#token=` part signs this browser in; the token is kept in the browser's storage for that address. The board listens only on 127.0.0.1 and every API request needs the token, so other local users and other sites cannot use the board without it. Changes made by sessions show up on the open page within a second.

## Sessions in tmux

`trk run --card <id>` starts Claude Code for that card in a tmux session named `trk-…` in the card's project folder and attaches it to your terminal; `trk run --resume <session id>` resumes a session the same way, and arguments after `--` go to `claude`. Add `--detached` to leave it running in the background.

On the board, a card's Terminal tab shows one button for its current session: Open terminal when it runs in tmux, Resume here when it runs in a terminal outside tmux (close it there first), Resume when it has ended, Start session when there is none. Closing the tab only detaches; the session keeps running. Sessions whose tmux pane disappears are marked ended within ten seconds. A tmux setting that closes the session by itself at once, such as `destroy-unattached on`, shows up as "exited as soon as it started".

Inside tmux, `trk run` switches your client to the new session when it runs on the same tmux socket; otherwise it prints the `tmux attach` command instead of nesting.

## Troubleshooting

An unexpected failure prints `trk: <first line>` and exits with 2; run with `TRK_DEBUG=1` to print the stack. Domain and usage errors, such as an unknown card, print `trk: <message>` and exit with 1.

## Known limitations

After `/clear` the new session keeps the card only when Claude Code exports `CLAUDE_PID` or the session runs in tmux; otherwise it starts without a card.

A session started outside tmux cannot be opened in the browser, only resumed into a new tmux session.

Step numbers can change when someone reorders the plan on the board; `trk plan check`, `uncheck` and `edit` echo the step they touched so an agent can notice.

## License

MIT
