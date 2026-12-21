---

title: Usage statistics
description: What Tabline shares when you agree, what it never shares, and how to turn it off.
---

Tabline asks once whether you want to share anonymous usage statistics. The box in the question is checked; nothing is sent until you press **Share**, and clearing the box turns the button into **Don’t share**. Closing the question counts as a refusal. You can change your answer in **Settings, Privacy**.

## What is shared

- the kind of action, for example `send steps`, `create card` or `connect session to Telegram`, without the card or the text;
- which screen you opened: a card, a category of Remote or Settings, the profile, or on a phone Plan, Notes, Files or Terminal, without saying which card;
- whether the action was done, refused or failed, the status code and the kind of error, without its text;
- how long it took, and whether it came from the board's computer or a paired device;
- that the board started;
- that you agreed to share, in the question or in Settings; a refusal is not sent;
- the Tabline version, the operating system and the time.

Events carry a random number made when you agree. It is deleted when you stop sharing, and agreeing again makes a new one.

## What is never shared

Cards, steps, notes, files, code, folder names, terminal output, Claude Code sessions, your account and your email address.

## Where it goes

The board sends the events once a minute to [PostHog](https://posthog.com), on servers in the EU. We ask PostHog not to build a profile of you or look up your location.

## Turning it off for good

Start the board with `DO_NOT_TRACK=1` or `TABLINE_STATISTICS=off`. The board then neither asks nor sends anything.
