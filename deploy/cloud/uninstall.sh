#!/usr/bin/env bash
set -euo pipefail

deploy=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../packages/server/src/relay-deploy" && pwd)

usage() {
  echo "usage: deploy/cloud/uninstall.sh [--key SSH_KEY] [--port SSH_PORT] [--purge] [--dry-run] HOST" >&2
  exit 2
}

key=
port=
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
    --port)
      [ "$#" -ge 2 ] || usage
      port=$2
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
node "$deploy/main.ts" cloud-uninstall "$purge" "$work/uninstall.sh"
run_command=$(node "$deploy/main.ts" run-command)

if [ "$dry_run" = true ]; then
  echo "Dry run: nothing is sent to $target."
  echo
  echo "Would run: ${ssh_command[*]} '$run_command' <<'SCRIPT'"
  cat "$work/uninstall.sh"
  echo "SCRIPT"
  exit 0
fi

"${ssh_command[@]}" "$run_command" < "$work/uninstall.sh"
