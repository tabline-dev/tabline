---

title: Profile and plans
description: The Profile view, the Free, Pro and Team plans and the waitlist.
---

The Profile view (the person icon below Settings) shows the plans, as on the landing page: Free, the plan you are on, with everything the board does on your machine; Pro, planned, for the hosted services; and Team, coming soon. Nothing can be bought and there is no sign-in yet, and no feature needs a paid plan.

The Pro card has a "Notify me" form and the Team card an "I want Team" form: each puts the email you type on the cloud's waitlist for that plan, and the card then says "You're on the list as …". The page links the cloud's privacy policy under the cards. A device paired through the relay sees the plans without the forms, and the line "Join the waitlist on the board's own machine".

The board sends waitlist sign-ups to `https://cloud.tabline.tech` unless `TABLINE_CLOUD_URL` or `cloudUrl` in `~/.tabline/account.json` names another cloud. A cloud address must use https; plain http works only for 127.0.0.1 or localhost.

The board's sign-in, payment and entitlement routes stay in the server for when Pro opens; the page no longer uses them. A board signed in to the cloud before keeps its token and Pro entitlement in `account.json`, readable only by you, and refreshes them at start and every six hours. It checks the entitlement against the key in `TABLINE_CLOUD_PUBLIC_KEY`, or the key in `account.json`.
