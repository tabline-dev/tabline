---

title: Running the cloud
description: For the owner of a Tabline cloud, covering configuration, waitlist, deploying, payments and receipts.
---

This section is for the owner of a Tabline cloud; board users need none of it.

`packages/cloud` is the server that holds accounts and the Pro plan. It signs a board in by a six-digit code sent by email, keeps one revocable session per board, and answers `GET /v1/me` with the plan and an entitlement signed with its Ed25519 key, which a board checks with `@tracker/cloud/entitlement` alone.

## Configuration

It runs as `node packages/cloud/src/main.ts` and reads its settings from the environment.

Required:

- `CLOUD_PUBLIC_URL`
- `CLOUD_SIGNING_KEY`: the path of an Ed25519 private key in PEM, made with `openssl genpkey -algorithm ed25519`
- `SMTP_HOST`
- `SMTP_FROM`

Optional:

- `CLOUD_PORT` (4700), `CLOUD_HOST` (127.0.0.1), `CLOUD_STATE_DIR` (`/var/lib/tracker-cloud`), `CLOUD_TRIAL_DAYS` (14).
- `CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR`: 300 sign-in emails an hour to addresses without an account, across the whole cloud; addresses with an account keep only their own limit of 5 an hour.
- `CLOUD_PLANS`: a JSON list such as `[{"id":"pro-1m","months":1,"price":"290.00"}]`; by default 1, 3 and 12 months for 290, 790 and 2900 ₽.
- `SMTP_PORT` (587 with STARTTLS; 465 means TLS from the start), `SMTP_USER` and `SMTP_PASSWORD`.
- `CLOUD_OWNER_EMAIL`, `CLOUD_OWNER_NAME` and `CLOUD_OWNER_INN` fill in the legal pages, and `CLOUD_PAGES_DIR` (`/etc/tracker-cloud/pages`) holds them.
- `CLOUD_SITE_ORIGINS` lists the landing page origins, separated by commas or spaces, whose pages may sign people up for the waitlist (`https://tabline.tech` by default; `none` allows none).

## The waitlist

`POST /v1/waitlist` with `{"email", "plan": "pro" | "team", "source": "board" | "site", "consent": true}` puts an address on the waitlist, once per address and plan; a repeat answers the same and keeps the first entry, but records the new consent. It takes JSON from the board and from the landing page's script, and the plain form a browser without JavaScript sends, where the ticked box arrives as `consent=yes`; it answers the form with a short page. Without that consent it answers 400 "Agree to the consent text to join the waitlist" and records nothing. Each entry keeps `consented_at`, the time of the consent, and `consent_text`, the consent text agreed to (`https://tabline.tech/consent 2026-12-16`); entries made before the cloud recorded consent have both empty. The landing publishes this endpoint for agents at `https://tabline.tech/.well-known/openapi.json`.

It takes 10 sign-ups an hour from one address (an IPv6 /64) and 100 from one /24 or /48, and `CLOUD_NEW_WAITLIST_ENTRIES_PER_HOUR` (200) new entries an hour across the whole cloud; past that it answers 429 and logs an `OWNER ACTION` line once an hour. It refuses a request whose `Origin` is not in `CLOUD_SITE_ORIGINS`. A browser sends `Origin: null` with the plain form when the landing page's referrer policy is `no-referrer` or `same-origin`, and the cloud then refuses it, so do not serve the landing with such a `Referrer-Policy` header; the page itself sets `strict-origin-when-cross-origin`. It sends no email.

`runuser -u tracker-cloud -- /opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/waitlist-cli.ts [pro | team]` prints the list as CSV, with the columns `email,plan,source,created_at,consented_at,consent_text`.

## Deploying the cloud

`deploy/cloud/install.sh [--key SSH_KEY] [--port SSH_PORT] [--dry-run] HOST DOMAIN` installs the cloud on a Debian or Ubuntu x86_64 server you reach as root over SSH, with nginx, certbot, curl and openssl, as `deploy/relay/install.sh` does for a [relay](/remote/deploying-a-relay/). Point the domain's DNS at the server first. The two can share one server: the cloud has its own user `tracker-cloud`, `/opt/tracker-cloud`, `/var/lib/tracker-cloud` (0700), `/etc/tracker-cloud/env` (0600, root), `tracker-cloud.service` (256 MB at most, the relay's hardening, writes only to its state folder), the nginx site `tracker-cloud.conf` proxying to 127.0.0.1:4700 with a 64 KB body cap, its own lock and logs. When a relay on the server already has Node 24, the cloud copies it instead of downloading it again.

On the first install the script asks, in your terminal, for the SMTP host, port, user, password and sender, the YooKassa shop id and secret key, whether the shop is a test shop, whether to issue receipts in Мой налог, and your email, full name and INN for the legal pages. Secrets are not shown as you type. The answers go to the server only over SSH's standard input, into `/etc/tracker-cloud/env`; they never appear in a command line or in the script the server runs. The server generates the entitlement signing key in `/var/lib/tracker-cloud/signing-key.pem` (0600, owned by `tracker-cloud`), and the install ends by printing the public key, which the board pins. Later runs keep the settings, the key and the pages, and only update the app. `--dry-run` prints every command and the whole server script without connecting. To change a setting, edit `/etc/tracker-cloud/env` on the server and run `systemctl restart tracker-cloud`.

## Uninstalling, purging and restoring

`deploy/cloud/uninstall.sh [--key SSH_KEY] [--port SSH_PORT] [--purge [--no-backup]] [--dry-run] HOST` removes the service, the site, `/opt/tracker-cloud` and the user. It keeps the database and signing key in `/var/lib/tracker-cloud`, now owned by root so no later system user inherits them, plus the settings and pages in `/etc/tracker-cloud`, the ACME webroot and the certificate.

`--purge` removes those too, with every payment and refund record, the signing key and the Мой налог sign-in. It first asks you to type the cloud's domain. It then stops the cloud and backs up `/var/lib/tracker-cloud` and the pages into `/root/tracker-cloud-backup-<UTC time>.tar.gz` on the server (0600, root; the settings file with its secrets is left out). It copies the archive into the current folder here (0600) and checks that the copy reads back. If any of that fails, nothing is removed. `--no-backup` skips the backup; do not use it while the database holds payments you must keep for tax accounting.

To restore a backup on a server:

1. Unpack it as root with `tar -xzf tracker-cloud-backup-<time>.tar.gz -C /`, which recreates `/var/lib/tracker-cloud` and `/etc/tracker-cloud/pages`.
2. Run `deploy/cloud/install.sh HOST DOMAIN` and answer the settings questions again. The install keeps the restored database, signing key and pages, and gives the state back to `tracker-cloud`.

## Legal pages

The legal pages `https://DOMAIN/offer` and `https://DOMAIN/privacy` are rendered from `/etc/tracker-cloud/pages/offer.md` and `privacy.md`. The first install copies Russian drafts from `packages/cloud/pages`; later installs never overwrite them, so you edit them on the server and the change shows at once. `{{OWNER_NAME}}`, `{{OWNER_INN}}`, `{{OWNER_EMAIL}}` and `{{SITE_URL}}` are filled in from the settings. The drafts start with a line saying they are drafts: review the text, then remove that line. Profile links the privacy policy under the plan cards.

## Payments

Payments go through YooKassa, prepaid only. Set `YOOKASSA_SHOP_ID` and `YOOKASSA_SECRET_KEY` to turn them on; without them `POST /v1/payments` answers that payments are not set up. Set `YOOKASSA_TEST=true` while the shop is a YooKassa test shop: the cloud then accepts only test payments, and live payments only without it.

YooKassa must send its HTTP notifications to `https://<cloud>/v1/yookassa/notifications`. The cloud accepts them only from YooKassa's published addresses, and only through a proxy on the same machine that sets `X-Real-IP`. It never trusts the body: it fetches the payment or refund from YooKassa and acts on that. Every 5 minutes it also checks unpaid orders from the last day, in case a notification was lost. A refund shortens Pro by the refunded share of the period.

## Receipts in Мой налог

Receipts go to Мой налог when `NPD_ENABLED=true`, and never while `YOOKASSA_TEST=true`, so test payments make no real receipts. Sign the cloud in to Мой налог once; the install offers it at the end. On the server, as root, `runuser -u tracker-cloud -- /opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/npd-login-cli.ts` asks for the phone number and the code from the SMS and keeps the refresh token in the cloud database. Run it as `tracker-cloud`, never as root, or the service can no longer open its database.

The cloud retries a receipt that fails with a growing pause. After five failures, or after two days, it logs a line starting with `OWNER ACTION` saying what to do by hand in Мой налог. A refund cancels the receipt, and a partial refund issues a new receipt for the rest.

When Мой налог does not answer whether it made a receipt, the cloud does not declare the income again: it logs an `OWNER ACTION` line, and once you have looked in Мой налог, `runuser -u tracker-cloud -- /opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/receipt-resolve-cli.ts <payment id> <receipt uuid>` keeps the receipt you found, or `... <payment id> retry` issues it again. `... <payment id> cancelled` records a receipt you cancelled by hand after the cloud gave up cancelling it.

With `CLOUD_OWNER_EMAIL` set, the cloud also emails you once a day for as long as a receipt is in doubt, failed for good, or Мой налог is signed out while receipts are on. The email lists the order and payment ids and what to do. The cloud emails the buyer when a payment arrives, then again with the receipt link, and every account three days before Pro ends and when it ends.
