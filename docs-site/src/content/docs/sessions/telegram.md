---

title: Telegram
description: Sign the board in to Telegram so each Claude Code session gets its own bot.
---

Remote → Telegram signs the board in to your own Telegram account, so that it can later create a bot for each session through @BotFather. Enter the api_id and api_hash of an app you create on my.telegram.org and your phone number, then the login code Telegram sends and, if the account has one, its two-step password. The board keeps neither the code nor the password.

It stores the account's session in `~/.tabline/telegram/account.session` (under `$TABLINE_HOME` when that is set), readable only by you. That file grants full access to your Telegram account, so keep it private. Sign out on the Remote tab logs the session out of Telegram and deletes the file; you can also end it from Telegram under Settings → Devices. If Telegram ends the session, the Remote tab says "Telegram signed this board out" and offers Sign in again. The Remote tab also tells you when the Telegram plugin for Claude Code or Bun, which the plugin runs on, is missing.

Signing in to Telegram, its code, password and Start over, and Sign out also work only on the board's own machine. A paired device sees the account and its state read-only, without the phone number, and the line "Sign in to or out of Telegram on the board's own machine".

## Switching Telegram off

The Telegram switch in the Telegram account block turns the bots off without signing out. While it is off, new and resumed sessions start without a bot, and a resumed session gives its bot back to the board. A session that is already running keeps its bot until it restarts, because Claude Code reads its channels only at launch. Turn the switch on again and the next session you start or resume gets a bot as before. A session that uses your own bot is not affected. The switch works only on the board's own machine.

## A bot for every session

While the account is signed in, the Telegram switch is on and both are installed, every session the board starts with New session, and every session you move into the board from outside, gets its own bot. New session has a Telegram bot checkbox, checked each time you open the form; clear it to start the session without a bot, and it then gets none on a later Resume until you press Connect bot. The board starts Claude Code with `--channels plugin:telegram@claude-plugins-official` and points the plugin at the bot's folder, `telegram/bots/<bot id>/` under the tracker home, which holds the bot's token and lets only your Telegram account write to it, so there is no pairing step.

The Telegram bot checkbox next to Resume shows whether the session comes back with a bot. Clear it to resume without one: the session's bot becomes free for other sessions, and later resumes leave the checkbox clear until you tick it again. The checkbox does not show for a session that uses your own bot or on a device with limited access.

With the checkbox left as it is, Resume keeps the session's bot, or gives one to a session that has none, for example after End or when you resume a session from the `+` list. Ending a session, from the board or in Claude Code, gives its bot back to the board once its Claude Code has exited, and after a 30-second rest the next session that needs a bot gets a returned one, renamed after it, before the board creates a new one.

The board keeps one spare bot ready so a new session rarely waits; when it has to create one and cannot, because BotFather asks to wait or the account already has the 20 bots Telegram allows, the session starts without a bot and the board says why. Sessions that already use the plugin's own folder, and sessions started outside the board, are left alone.

## Per-session settings

The gear of a session has a Telegram section. It shows the session's bot as a link to its Telegram page, with Disconnect bot, or "No bot" with Connect bot. Both restart the session after you confirm, because Claude Code reads its channels only at launch: Connect gives it a bot the way a new session gets one, and Disconnect gives the bot back and starts the session without the channel. A disconnected session gets no bot on a later Resume until you connect it again. A session that uses the plugin's own folder shows that and has no buttons.

Remote → Telegram holds reply instructions for every session, and a session can replace them with its own in its Telegram section. A session with a board bot receives them at its start, after its card, as "Telegram messages reach this session through the telegram channel. The user's instructions for them: …", so a change takes effect the next time the session starts.

## The bots' profile

Remote → Telegram also holds the bots' profile: a name template (`{session}` stands for the session title, or its folder name; Telegram keeps 64 characters), a description, an about text, an avatar (PNG or JPEG up to 5 MB, kept in `telegram/avatar.png` or `avatar.jpg` under the tracker home) and a command menu of up to 20 commands. A command chosen from a bot's menu reaches the session as a normal message. The Telegram plugin sets its own private chat menu (/start, /help, /status) each time a session starts, so the board checks the menu of every session bot once a minute and puts your commands back in front of the plugin's; a command of yours with the same name replaces the plugin's.

The board sets the name when it gives a bot to a session and the other parts right after the launch, and when you save the profile it updates every bot. It only sends BotFather the parts that changed for each bot, one request at a time, and waits as long as BotFather asks when it says to slow down. The Remote tab shows whether the bots are up to date, how many are still being updated or how long the board is waiting, and which bots failed and why. After a restart the board compares each bot with the profile and finishes what is left.
