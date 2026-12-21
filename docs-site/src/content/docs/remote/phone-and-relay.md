---

title: Phone and relay
description: Reach the board and its Claude Code sessions from a phone or another computer through a relay, and pair devices safely.
---

The Remote tab gathers remote access, your own relay server and Telegram, with a one-line summary of what is on at its top.

A relay lets a phone or another computer reach the board while `tabline board` keeps running on your machine behind NAT: the board opens an outgoing tunnel to the relay (`packages/relay`, run behind nginx with TLS), and the relay forwards browser traffic through it. To get a relay, [let the board deploy one](/remote/deploying-a-relay/).

## Connecting the board to a relay

In Remote → Remote access, press "Set up", then "Connect to it". Once the board is connected, the Server block has it, as "Use another relay" when the board manages that server. The form takes the address of a relay that already runs and its enrollment secret. On the command line, `tabline remote connect https://your-relay` does the same: it asks for the relay's enrollment secret (or reads it from `--secret-file <path>`), creates a key pair for this board, registers the public key with the relay and keeps the pair in `~/.tabline/remote.json`, readable only by you.

From then on `tabline board` keeps the tunnel open and reconnects by itself; Remote → Remote access shows the server it goes through, the board's address, the tunnel state and a switch to turn it off and on. `tabline remote status` shows the relay and the switch, and `tabline remote disconnect` forgets the relay; a running board closes its tunnel within a few seconds. Requests through the relay never accept the board token.

## Pairing a phone

To use the board from a phone, open Remote → Remote access on the board's own machine and press the plus icon ("Add a device") in the Devices block on the right. The blocks of Remote access and Telegram move, resize and maximize like the panes of a session, and the board remembers their places; "Reset pane layout" in Settings puts them back. In a window as narrow as a phone, icons at the top switch between Connection, Server and Devices. It shows a QR code and the link `https://<relay>/pair#<code>`; the code works once and only for five minutes, and a board restart voids it. Scan it, check the device name the page suggests ("iPhone Safari") and press Pair: the phone gets its own device token, keeps it where the browser keeps the board token, and opens the board.

Only the pair page and the board's own files load through the relay without a device token; every API call, the change feed and terminals need one. The Devices block shows each device with when it was paired and last seen, and Revoke cuts a device off at once, closing its open change feed and terminals; the phone then says "This device is not paired with the board any more".

Turning remote access on and off, pairing and the device list work only on the board's own machine, never through the relay.

## Pair only devices you trust

Pair only devices you trust as much as this machine. A paired device opens terminals, so it gets a shell on the machine as you. Through that shell it can read every local secret: the Telegram account session in `~/.tabline/telegram/account.session`, the bot tokens in `~/.tabline/telegram/bots/*/.env`, the board's relay key in `~/.tabline/remote.json`, the board token in `~/.tabline/token`, and anything else in your home folder. It can also change the reply instructions that every new session with a bot receives. Revoke stops the device from reaching the board again, but it does not undo what the device already copied or changed.

If a device you lose, or one you no longer trust, may have been used that way:

1. Revoke the device in Remote → Remote access.
2. Press Sign out in Remote → Telegram, which logs the copied account session out of Telegram, and sign in again.
3. Run `tabline remote connect https://your-relay` again. The board gets a new key, and the relay replaces the old one and drops any tunnel opened with it.
4. Check the reply instructions in Remote → Telegram and in each session's Telegram section, and the bots' profile.
5. If the bot tokens may have been copied, revoke them: send `/revoke` to @BotFather and pick each bot. The board still holds the old tokens, so a revoked bot stops working for its session.
