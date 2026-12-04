#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: deploy/relay/uninstall.sh [--key SSH_KEY] [--purge] [--dry-run] HOST" >&2
  exit 2
}

key=
purge=false
dry_run=false
positional=()
while [ "$#" -gt 0 ]; do
  case $1 in
    --key)
      [ "$#" -ge 2 ] || usage
      key=$2
      shift 2
      ;;
    --purge)
      purge=true
      shift
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    -*)
      usage
      ;;
    *)
      positional+=("$1")
      shift
      ;;
  esac
done
[ "${#positional[@]}" -eq 1 ] || usage

host=${positional[0]}
if ! [[ $host =~ ^([a-z_][a-z0-9_-]*@)?[A-Za-z0-9.:-]+$ ]]; then
  echo "uninstall.sh: $host is not a host name or address" >&2
  exit 2
fi
case $host in
  *@*) target=$host ;;
  *) target=root@$host ;;
esac

ssh_command=(ssh)
if [ -n "$key" ]; then
  ssh_command+=(-i "$key")
fi
ssh_command+=("$target")

remote_script() {
  cat <<EOF
set -euo pipefail
purge=$purge
EOF
  cat <<'EOF'
site=/etc/nginx/sites-available/tracker-relay.conf
enabled=/etc/nginx/sites-enabled/tracker-relay.conf

domain=
if [ -f /etc/tracker-relay/env ]; then
  domain=$(sed -n 's/^RELAY_PUBLIC_HOST=//p' /etc/tracker-relay/env)
fi

if [ -f /etc/systemd/system/tracker-relay.service ]; then
  systemctl disable --now tracker-relay.service || true
  rm -f /etc/systemd/system/tracker-relay.service /etc/systemd/system/tracker-relay.service.next
  systemctl daemon-reload
fi

if [ -e "$site" ] || [ -L "$enabled" ]; then
  rm -f "$enabled" "$site" "$site.next" "$site.previous"
  if nginx -t; then
    systemctl reload nginx
  else
    echo "tracker-relay: nginx -t fails without the tracker relay site, so nginx was not reloaded" >&2
  fi
fi

rm -rf /opt/tracker-relay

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
  echo "tracker-relay: removed; kept /var/lib/tracker-relay, /etc/tracker-relay, /var/www/tracker-relay-acme and the certificate (use --purge to remove them)"
fi
EOF
}

run_command=$(cat "$(dirname "${BASH_SOURCE[0]}")/run-remote-script")

if [ "$dry_run" = true ]; then
  echo "Dry run: nothing is sent to $target."
  echo
  echo "Would run: ${ssh_command[*]} '$run_command' <<'SCRIPT'"
  remote_script
  echo "SCRIPT"
  exit 0
fi

remote_script | "${ssh_command[@]}" "$run_command"
