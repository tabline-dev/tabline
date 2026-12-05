root=/opt/tracker-relay
site=/etc/nginx/sites-available/tracker-relay.conf
enabled=/etc/nginx/sites-enabled/tracker-relay.conf
current_step=Upload

step() {
  current_step=$1
  echo "::step $1"
}

fail() {
  echo "::fail $current_step $*"
  exit 1
}

trap 'echo "::fail $current_step the command on line $LINENO failed"' ERR

step Upload
command -v flock >/dev/null || fail "flock is missing on the server"
exec 9>/run/tracker-relay.lock
flock -n 9 || fail "Another install is still running on the server; wait a minute and deploy again"
[ "$(id -u)" = 0 ] || fail "the install needs root; log in as root"
for tool in __PROGRAMS__; do
  command -v "$tool" >/dev/null || fail "$tool is missing on the server"
done
[ "$(uname -m)" = x86_64 ] || fail "only x86_64 servers are supported"
[ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ] || fail "nginx has no sites-available and sites-enabled folders"
domain_pattern=${domain//./\\.}
if grep -rlsE "server_name[^;]*[[:space:]]$domain_pattern[[:space:];]" /etc/nginx/sites-enabled/ | grep -vx "$enabled" | grep -q .; then
  fail "another nginx site already serves $domain"
fi
[ -f "$root/incoming/relay.tgz" ] || fail "the relay package did not arrive on the server"

step Node
install -d -m 0755 -o root -g root "$root" "$root/releases" /var/www/tracker-relay-acme
node_dir=$root/node-$node_version-linux-x64
if [ ! -x "$node_dir/bin/node" ]; then
  download=$(mktemp -d "$root/download.XXXXXX")
  curl -fsSL -o "$download/node-$node_version-linux-x64.tar.gz" "https://nodejs.org/dist/$node_version/node-$node_version-linux-x64.tar.gz"
  curl -fsSL -o "$download/SHASUMS256.txt" "https://nodejs.org/dist/$node_version/SHASUMS256.txt"
  (cd "$download" && grep "  node-$node_version-linux-x64.tar.gz\$" SHASUMS256.txt | sha256sum --check --strict -)
  tar --no-same-owner -xzf "$download/node-$node_version-linux-x64.tar.gz" -C "$download"
  rm -rf "$node_dir"
  mv "$download/node-$node_version-linux-x64" "$node_dir"
  rm -rf "$download"
fi
ln -sfn "$node_dir" "$root/node.next"
mv -Tf "$root/node.next" "$root/node"
for old in "$root"/node-v*-linux-x64; do
  [ "$old" = "$node_dir" ] || rm -rf "$old"
done

step Relay
id -u tracker-relay >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --user-group tracker-relay
install -d -m 0700 -o tracker-relay -g tracker-relay /var/lib/tracker-relay
chown -R tracker-relay:tracker-relay /var/lib/tracker-relay
release_dir=$root/releases/$release
rm -rf "$release_dir.partial"
install -d -m 0755 "$release_dir.partial"
tar --no-same-owner -xzf "$root/incoming/relay.tgz" -C "$release_dir.partial"
chown -R root:root "$release_dir.partial"
chmod -R u=rwX,go=rX "$release_dir.partial"
rm -rf "$release_dir"
mv "$release_dir.partial" "$release_dir"
previous=$(readlink "$root/app" || true)
ln -sfn "$release_dir" "$root/app.next"
mv -Tf "$root/app.next" "$root/app"
rm -rf "$root/incoming"
for old in "$root"/releases/*; do
  [ "$old" = "$release_dir" ] || [ "$old" = "$previous" ] || rm -rf "$old"
done

install -d -m 0755 -o root -g root /etc/tracker-relay
secret=
if [ -f /etc/tracker-relay/env ]; then
  secret=$(sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env)
fi
secret_is_new=false
if [ -z "$secret" ]; then
  secret=$(openssl rand -hex 32)
  secret_is_new=true
fi
(
  umask 077
  cat > /etc/tracker-relay/env.next <<ENV
RELAY_PORT=4600
RELAY_HOST=127.0.0.1
RELAY_STATE_DIR=/var/lib/tracker-relay
RELAY_PUBLIC_HOST=$domain
RELAY_ENROLL_SECRET=$secret
ENV
)
chown root:root /etc/tracker-relay/env.next
chmod 0600 /etc/tracker-relay/env.next
mv -f /etc/tracker-relay/env.next /etc/tracker-relay/env

step Service
cat > /etc/systemd/system/tracker-relay.service.next <<'UNIT'
__UNIT__
UNIT
mv -f /etc/systemd/system/tracker-relay.service.next /etc/systemd/system/tracker-relay.service
systemctl daemon-reload
systemctl enable tracker-relay.service
systemctl restart tracker-relay.service

step Site
write_site() {
  local listens_on_ipv6=$1
  if [ -f "$site" ]; then
    cp -p "$site" "$site.previous"
  else
    rm -f "$site.previous"
  fi
  if [ "$listens_on_ipv6" = yes ]; then
    cp "$site.next" "$site"
  else
    grep -v 'listen \[::\]' "$site.next" > "$site"
  fi
  rm -f "$site.next"
  chmod 0644 "$site"
  ln -sfn "$site" "$enabled"
  if ! nginx -t; then
    if [ -f "$site.previous" ]; then
      mv -f "$site.previous" "$site"
    else
      rm -f "$enabled" "$site"
    fi
    fail "nginx -t refused the tracker relay site; it was taken back and nginx was not reloaded"
  fi
  rm -f "$site.previous"
  systemctl reload nginx
}

ipv6=no
if grep -rqs 'listen[[:space:]]*\[::\]' /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ /etc/nginx/nginx.conf; then
  ipv6=yes
fi

certificate=/etc/letsencrypt/live/$domain/fullchain.pem
if [ ! -f "$certificate" ]; then
  cat > "$site.next" <<'SITE'
__HTTP_SITE__
SITE
  write_site "$ipv6"
fi

step Certificate
if [ ! -f "$certificate" ]; then
  certbot certonly --webroot -w /var/www/tracker-relay-acme -d "$domain" --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook 'nginx -t && systemctl reload nginx'
fi

cat > "$site.next" <<'SITE'
__FULL_SITE__
SITE
write_site "$ipv6"

step Health
wait_for() {
  local url=$1
  for _ in $(seq 1 30); do
    if curl -fsS "$url" >/dev/null; then
      return 0
    fi
    sleep 1
  done
  fail "$url did not answer"
}
wait_for http://127.0.0.1:4600/_relay/health
wait_for "https://$domain/_relay/health"

echo "tracker-relay: running at https://$domain"
__SECRET_NOTICE__
echo "::done"
