current_step=Backup

step() {
  current_step=$1
  echo "::step $1"
}

fail() {
  echo "::fail $current_step $*"
  exit 1
}

trap 'echo "::fail $current_step the command on line $LINENO failed"' ERR

if ! command -v flock >/dev/null || ! { exec 9>/run/tracker-cloud.lock && flock -n 9; }; then
  fail "Another install is still running on the server; wait a minute and remove again"
fi

step Backup
[ -d /var/lib/tracker-cloud ] || fail "there is no cloud state in /var/lib/tracker-cloud to back up"
if [ -f /etc/systemd/system/tracker-cloud.service ]; then
  systemctl stop tracker-cloud.service
fi
archive=/root/tracker-cloud-backup-$(date -u +%Y%m%d%H%M%S).tar.gz
contents=(var/lib/tracker-cloud)
if [ -d /etc/tracker-cloud/pages ]; then
  contents+=(etc/tracker-cloud/pages)
fi
rm -f "$archive.partial"
(
  umask 077
  tar -czf "$archive.partial" -C / "${contents[@]}"
)
chown root:root "$archive.partial"
chmod 0600 "$archive.partial"
tar -tzf "$archive.partial" >/dev/null || fail "the backup archive could not be read back"
mv -f "$archive.partial" "$archive"
echo "::backup $archive"
echo "::done"
