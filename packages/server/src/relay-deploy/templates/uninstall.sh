site=/etc/nginx/sites-available/tracker-relay.conf
enabled=/etc/nginx/sites-enabled/tracker-relay.conf
current_step=Service

step() {
  current_step=$1
  echo "::step $1"
}

trap 'echo "::fail $current_step the command on line $LINENO failed"' ERR

if ! command -v flock >/dev/null || ! { exec 9>/run/tracker-relay.lock && flock -n 9; }; then
  echo "::fail $current_step Another install is still running on the server; wait a minute and remove again"
  exit 1
fi

domain=
if [ -f /etc/tracker-relay/env ]; then
  domain=$(sed -n 's/^RELAY_PUBLIC_HOST=//p' /etc/tracker-relay/env)
fi

step Service
if [ -f /etc/systemd/system/tracker-relay.service ]; then
  systemctl disable --now tracker-relay.service || true
  rm -f /etc/systemd/system/tracker-relay.service /etc/systemd/system/tracker-relay.service.next
  systemctl daemon-reload
fi

step Site
if [ -e "$site" ] || [ -L "$enabled" ]; then
  rm -f "$enabled" "$site" "$site.next" "$site.previous"
  if nginx -t; then
    systemctl reload nginx
  else
    echo "tracker-relay: nginx -t fails without the tracker relay site, so nginx was not reloaded"
  fi
fi

step Files
rm -rf /opt/tracker-relay

if [ -d /var/lib/tracker-relay ]; then
  chown -R root:root /var/lib/tracker-relay
fi
if id -u tracker-relay >/dev/null 2>&1; then
  userdel tracker-relay
fi

if [ "$purge" = true ]; then
  rm -rf /var/lib/tracker-relay /etc/tracker-relay /var/www/tracker-relay-acme
  rm -f /var/log/nginx/tracker-relay.access.log* /var/log/nginx/tracker-relay.error.log*
  if [ -n "$domain" ] && [ -d "/etc/letsencrypt/live/$domain" ]; then
    certbot delete --cert-name "$domain" --non-interactive
  fi
  echo "tracker-relay: removed, with its state, settings, logs and certificate"
else
  echo "tracker-relay: removed; kept /var/lib/tracker-relay, /etc/tracker-relay, /var/www/tracker-relay-acme and the certificate"
fi
echo "::done"
