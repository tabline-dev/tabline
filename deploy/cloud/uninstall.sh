#!/usr/bin/env bash
set -euo pipefail

deploy=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../packages/server/src/relay-deploy" && pwd)

usage() {
  echo "usage: deploy/cloud/uninstall.sh [--key SSH_KEY] [--port SSH_PORT] [--purge [--no-backup]] [--dry-run] HOST" >&2
  exit 2
}

key=
port=
purge=false
backup=true
dry_run=false
positional=()
while [ "$#" -gt 0 ]; do
  case $1 in
    --key)
      [ "$#" -ge 2 ] || usage
      key=$2
      shift 2
      ;;
    --port)
      [ "$#" -ge 2 ] || usage
      port=$2
      shift 2
      ;;
    --purge)
      purge=true
      shift
      ;;
    --no-backup)
      backup=false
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
if [ "$backup" = false ] && [ "$purge" = false ]; then
  usage
fi

host=${positional[0]}
if ! [[ $host =~ ^([a-z_][a-z0-9_-]*@)?[A-Za-z0-9.:-]+$ ]]; then
  echo "uninstall.sh: $host is not a host name or address" >&2
  exit 2
fi
if [ -n "$port" ] && { ! [[ $port =~ ^[0-9]{1,5}$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; }; then
  echo "uninstall.sh: $port is not a port number" >&2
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
if [ -n "$port" ]; then
  ssh_command+=(-p "$port")
fi
ssh_command+=("$target")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
run_command=$(node "$deploy/main.ts" run-command)
domain_command=$(node "$deploy/main.ts" cloud-domain-command)

if [ "$dry_run" = true ]; then
  node "$deploy/main.ts" cloud-uninstall "$purge" none "$work/uninstall.sh"
  echo "Dry run: nothing is sent to $target."
  if [ "$purge" = true ]; then
    echo
    echo "Would run: ${ssh_command[*]} '$domain_command' and ask you to type that domain to confirm."
    if [ "$backup" = true ]; then
      node "$deploy/main.ts" cloud-backup "$work/backup.sh"
      echo "Would stop the cloud and back up /var/lib/tracker-cloud and the pages into /root/tracker-cloud-backup-<UTC time>.tar.gz on the server, copy it to ./ here, and check the copy before deleting anything:"
      echo "Would run: ${ssh_command[*]} '$run_command' <<'SCRIPT'"
      cat "$work/backup.sh"
      echo "SCRIPT"
    else
      echo "Would delete the database, the signing key and the payment records without any backup (--no-backup)."
    fi
  fi
  echo
  echo "Would run: ${ssh_command[*]} '$run_command' <<'SCRIPT'"
  cat "$work/uninstall.sh"
  echo "SCRIPT"
  exit 0
fi

backup_path=none
if [ "$purge" = true ]; then
  domain=$("${ssh_command[@]}" "$domain_command" < /dev/null)
  if [ -z "$domain" ]; then
    echo "uninstall.sh: $target has no cloud settings naming its domain; remove it without --purge" >&2
    exit 1
  fi
  echo "--purge deletes the cloud database with every payment and refund record, the signing key and the Мой налог sign-in on $target." >&2
  printf 'Type %s to confirm: ' "$domain" >&2
  IFS= read -r typed || typed=
  if [ "$typed" != "$domain" ]; then
    echo "uninstall.sh: the domain did not match; nothing was removed" >&2
    exit 1
  fi
  if [ "$backup" = true ]; then
    node "$deploy/main.ts" cloud-backup "$work/backup.sh"
    if ! backup_output=$("${ssh_command[@]}" "$run_command" < "$work/backup.sh"); then
      printf '%s\n' "$backup_output"
      echo "uninstall.sh: the backup failed; nothing was removed." >&2
      echo "The cloud may be stopped. Start it again with: ${ssh_command[*]} 'systemctl start tracker-cloud.service'" >&2
      exit 1
    fi
    printf '%s\n' "$backup_output"
    backup_path=$(printf '%s\n' "$backup_output" | sed -n 's/^::backup //p' | tail -n 1)
    if ! fetch_command=$(node "$deploy/main.ts" cloud-fetch-backup-command "$backup_path"); then
      echo "uninstall.sh: the server did not name its backup; nothing was removed." >&2
      echo "The cloud is stopped. Start it again with: ${ssh_command[*]} 'systemctl start tracker-cloud.service'" >&2
      exit 1
    fi
    local_copy=$PWD/$(basename "$backup_path")
    if ! (umask 077 && "${ssh_command[@]}" "$fetch_command" < /dev/null > "$local_copy") || ! tar -tzf "$local_copy" >/dev/null 2>&1; then
      rm -f "$local_copy"
      echo "uninstall.sh: the backup could not be copied here; nothing was removed." >&2
      echo "The cloud is stopped. The backup is on the server in $backup_path." >&2
      echo "Start the cloud again with: ${ssh_command[*]} 'systemctl start tracker-cloud.service'" >&2
      exit 1
    fi
    chmod 0600 "$local_copy"
    echo "Backup: $backup_path on the server, and $local_copy here."
  fi
fi

node "$deploy/main.ts" cloud-uninstall "$purge" "$backup_path" "$work/uninstall.sh"
"${ssh_command[@]}" "$run_command" < "$work/uninstall.sh"
