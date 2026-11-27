# tracker

A local task board for people who run several Claude Code sessions at once,
across different projects.

Each card holds a plan: a checklist of what is done and what is left, plus notes.
A session attaches to a card and keeps it current while it works. You edit cards
in the web UI and open the session behind a card in an embedded terminal.

Status: early. Cards, plans and notes work from the command line and from Claude Code sessions; the web board comes next.

## Try it

Requires Node 24 and Claude Code. The `node` and `trk` on the PATH that Claude Code sees must be Node 24 (with nvm: `nvm alias default 24`).

    git clone <this repository> && cd tracker
    npm install
    (cd packages/cli && npm link)
    claude plugin marketplace add "$PWD"
    claude plugin install tracker@tracker

Start `claude` in any project. Once a session has a plan, it creates a card and keeps it current. See the cards with `trk card list --all` and `trk card show <id>`.

## Known limitations

A card taken with `trk card new` or `trk card take` is not carried over by `/clear`; the new session lists the in-progress cards so the agent can take it again.

## License

MIT
