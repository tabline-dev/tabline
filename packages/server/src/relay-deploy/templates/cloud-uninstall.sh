site=/etc/nginx/sites-available/tracker-cloud.conf
enabled=/etc/nginx/sites-enabled/tracker-cloud.conf
current_step=Service

step() {
  current_step=$1
  echo "::step $1"
}

trap 'echo "::fail $current_step the command on line $LINENO failed"' ERR

if ! command -v flock >/dev/null || ! { exec 9>/run/tracker-cloud.lock && flock -n 9; }; then
  echo "::fail $current_step Another install is still running on the server; wait a minute and remove again"
  exit 1
fi

if [ "$purge" = true ] && [ "$backup" != none ] && [ ! -s "$backup" ]; then
  echo "::fail $current_step the backup $backup is missing on the server, so nothing was removed"
  exit 1
fi

domain=
if [ -f /etc/tracker-cloud/env ]; then
  domain=$(sed -n "s|^CLOUD_PUBLIC_URL=https://||p" /etc/tracker-cloud/env)
fi

step Service
if [ -f /etc/systemd/system/tracker-cloud.service ]; then
  systemctl disable --now tracker-cloud.service || true
  rm -f /etc/systemd/system/tracker-cloud.service /etc/systemd/system/tracker-cloud.service.next
  systemctl daemon-reload
fi

step Site
if [ -e "$site" ] || [ -L "$enabled" ]; then
  rm -f "$enabled" "$site" "$site.next" "$site.previous"
  if nginx -t; then
    systemctl reload nginx
  else
    echo "tracker-cloud: nginx -t fails without the tracker cloud site, so nginx was not reloaded"
  fi
fi

step Files
rm -rf /opt/tracker-cloud

if [ -d /var/lib/tracker-cloud ]; then
  chown -R root:root /var/lib/tracker-cloud
fi
if id -u tracker-cloud >/dev/null 2>&1; then
  userdel tracker-cloud
fi

if [ "$purge" = true ]; then
  rm -rf /var/lib/tracker-cloud /etc/tracker-cloud /var/www/tracker-cloud-acme
  rm -f /var/log/nginx/tracker-cloud.access.log* /var/log/nginx/tracker-cloud.error.log*
  if [ -n "$domain" ] && [ -d "/etc/letsencrypt/live/$domain" ]; then
    certbot delete --cert-name "$domain" --non-interactive
  fi
  if [ "$backup" = none ]; then
    echo "tracker-cloud: removed, with its database, signing key, settings, pages, logs and certificate, without a backup"
  else
    echo "tracker-cloud: removed, with its database, signing key, settings, pages, logs and certificate; the backup stays in $backup"
  fi
else
  echo "tracker-cloud: removed; kept /var/lib/tracker-cloud (database and signing key, now owned by root), /etc/tracker-cloud, /var/www/tracker-cloud-acme and the certificate"
fi
echo "::done"
