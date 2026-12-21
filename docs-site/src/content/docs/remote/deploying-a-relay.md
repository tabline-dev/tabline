---

title: Deploying a relay
description: Let the board install a relay on your own server, or run the install scripts.
---

The easiest way to get a relay is to let the board deploy it. You need a Debian or Ubuntu x86_64 server you reach as root over SSH (the install runs as root and the checks refuse any other user), with nginx, certbot, curl and openssl; it does not need Node. First make the DNS A record of your domain point at the server's public address and wait until it resolves: certbot proves the domain over plain HTTP on port 80, so the certificate cannot be issued while the domain points elsewhere.

## From the board

On the board's own machine, open Remote → Remote access. Press "Set up" beside "Your own server". A board that is already connected shows the same settings at once, in the Server block:

1. Enter the server address (host name or IP), the SSH port (22 by default), the SSH user (`root`) and the domain, and pick an SSH key from the private keys found in `~/.ssh`, or "Use ssh-agent". Press Save. The board keeps these in `~/.tabline/remote-server.json` (readable only by you), and only the path of the key, never the key.
2. Press "Fetch host key". The board reads the server's host key with `ssh-keyscan` and shows its SHA256 fingerprint. Compare it with the server's own (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on its console) and press "Trust this key". Only then is it written to the board's own known-hosts file, `~/.tabline/remote-known-hosts`. A change of address or port forgets the confirmed key. Every later connection uses that file alone with strict host key checking, batch mode and a keepalive that gives up after a minute of silence, so a changed host key stops everything with a warning, and the board never asks the server anything on its own.
3. Press "Check the server". It shows, each with a reason, whether the domain resolves to the server, whether SSH login works, whether you are root there, whether the programs the install needs are there, whether the server is x86_64, whether nginx keeps its sites in `sites-available` and `sites-enabled`, and whether another nginx site already serves the domain.
4. Press Deploy. The steps show live: Upload, Node, Relay, Service, Site, Certificate, Health, then Enroll. A failed step shows the end of its output; Deploy again carries on from there, since the install can run any number of times. Cancel stops a deploy or removal that hangs, and Deploy again is safe afterwards. If the board is already enrolled with that relay and the relay still knows its key, it only turns remote access on. Otherwise, after a healthy deploy the board reads the enrollment secret from `/etc/tracker-relay/env` over SSH, enrolls itself as `tabline remote connect` does and turns remote access on. The secret only passes through the SSH connection and the enrollment request: it is never shown, logged or stored on your machine. "Add a device" is offered right away.

The actions under the server fields each open in a window of their own. "Fetch the host key again" says so when the key has not changed, and asks you to trust it only when it has. When the relay on the server differs from the one in your Tabline checkout, the Server block says "Update the relay" and its button reads "Update relay": the same deploy, which keeps the settings, the secret and the enrolled board. "Remove the relay" runs the uninstall below and turns remote access off; it keeps the certificate unless you tick "Also remove the certificate", which also removes the relay's state and settings on the server, so the board forgets the relay too. A paired device sees this section read-only: every action works only on the board's own machine.

## With the scripts

The same install is available as scripts, run from the repository root after `npm install`: `deploy/relay/install.sh HOST DOMAIN` (add `--key <ssh key>` for a specific key) uses your own `ssh` and its configuration, prints the enrollment secret on the first install and the next command for your machine, `tabline remote connect https://DOMAIN`. Both the board and the scripts pack `packages/relay` with its runtime dependency (`ws`), upload it, then send one script that the server stores in a private temporary file before running it, so no command in it can read the rest of the script as input. The script:

- creates the system user `tracker-relay` (no login shell, no home);
- downloads the official Node 24 linux-x64 build into `/opt/tracker-relay`, checked against nodejs.org's SHASUMS256.txt, only when that version is not there yet;
- unpacks the relay into a new folder under `/opt/tracker-relay/releases` and switches the `/opt/tracker-relay/app` link to it in one rename;
- keeps relay state in `/var/lib/tracker-relay` (0700, owned by the relay user);
- writes `/etc/tracker-relay/env` (0600, root), with an enrollment secret generated on the first install and kept on every later one;
- installs `tracker-relay.service`, which runs as the relay user with a read-only system, private /tmp, no access to /home and 256 MB of memory at most. The relay's buffers are sized to fit: 512 KiB per stream toward a slow browser and 8 MiB toward the board by default, which `RELAY_STREAM_BUFFER_BYTES` and `RELAY_TUNNEL_BUFFER_BYTES` in `/etc/tracker-relay/env` can change;
- adds one nginx site, `/etc/nginx/sites-available/tracker-relay.conf`, linked from `sites-enabled`. Port 80 answers the ACME challenge and redirects to HTTPS. HTTPS proxies everything, WebSockets included, to the relay on 127.0.0.1:4600, and sends `Strict-Transport-Security` for a year. Its access log (`/var/log/nginx/tracker-relay.access.log`) records only the path, never the query string, because device tokens travel in `?token=`. Its error log records only critical errors, since nginx's error lines quote the whole request.

`nginx -t` runs before every nginx reload. If nginx refuses the new site, the script puts back the previous version (or removes the new file) and stops without reloading. The certificate comes from `certbot certonly --webroot` with the webroot `/var/www/tracker-relay-acme`, for DOMAIN alone, and only when DOMAIN has no certificate yet. `certonly` never edits nginx configuration, so other sites stay as they are. The script also refuses to run if another enabled site already serves DOMAIN. At the end it waits for the relay's health check on the loopback and over HTTPS. Until the certificate exists, the port 80 site is already live and `https://DOMAIN` reaches whichever HTTPS site the server serves by default, with a certificate warning; once DNS is right, deploy again. `install.sh --dry-run` prints every remote command and file without connecting.

## Updating and removing

A relay deployed before attachments arrived refuses files over 10 MB, and the board then says to update the relay server. Open Remote → Remote access and press Update relay in the Server block, or run `install.sh` again, to raise the limit to 25 MB.

To update a relay, run `install.sh` again: it installs the new release, keeps the settings, the secret and the enrolled board, and restarts the service. `deploy/relay/uninstall.sh HOST` removes the service, the nginx site, `/opt/tracker-relay` and the relay user. It keeps `/var/lib/tracker-relay`, `/etc/tracker-relay`, the ACME webroot `/var/www/tracker-relay-acme` and the certificate, so the certificate keeps renewing. With `--purge` it removes those too, along with the relay's nginx logs.
