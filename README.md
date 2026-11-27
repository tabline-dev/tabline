# tracker

A local task board for people who run several Claude Code sessions at once,
across different projects.

Each card holds a plan: a checklist of what is done and what is left, plus notes.
A session attaches to a card and keeps it current while it works. You edit cards
in the web UI and open the session behind a card in an embedded terminal.

Status: early. Cards, plans and notes work from the command line, from Claude Code sessions and from the web board; embedded terminals come next.

## Try it

Requires Node 24 and Claude Code. The `node` and `trk` on the PATH that Claude Code sees must be Node 24 (with nvm: `nvm alias default 24`).

    git clone <this repository> && cd tracker
    npm install
    npm run build
    (cd packages/cli && npm link)
    claude plugin marketplace add "$PWD"
    claude plugin install tracker@tracker

Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `trk card list --all` and `trk card show <id>`.

After `git pull`, run `npm install && npm run build` again, otherwise `trk board` serves the old board.

Open the board with `trk board`. It prints a link whose `#token=` part signs this browser in; the token is kept in the browser's storage for that address. The board listens only on 127.0.0.1 and every API request needs the token, so other local users and other sites cannot use the board without it. Changes made by sessions show up on the open page within a second.

## Known limitations

A card taken with `trk card new` or `trk card take` is not carried over by `/clear`; the new session lists the in-progress cards so the agent can take it again.

Step numbers can change when someone reorders the plan on the board; `trk plan check`, `uncheck` and `edit` echo the step they touched so an agent can notice.

## License

MIT
