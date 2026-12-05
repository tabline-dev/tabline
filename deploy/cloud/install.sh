#!/usr/bin/env bash
set -euo pipefail

deploy=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../packages/server/src/relay-deploy" && pwd)

usage() {
  echo "usage: deploy/cloud/install.sh [--key SSH_KEY] [--port SSH_PORT] [--dry-run] HOST DOMAIN" >&2
  exit 2
}

key=
port=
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
[ "${#positional[@]}" -eq 2 ] || usage

host=${positional[0]}
domain=${positional[1]}

if ! [[ $host =~ ^([a-z_][a-z0-9_-]*@)?[A-Za-z0-9.:-]+$ ]]; then
  echo "install.sh: $host is not a host name or address" >&2
  exit 2
fi
if [ -n "$port" ] && { ! [[ $port =~ ^[0-9]{1,5}$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; }; then
  echo "install.sh: $port is not a port number" >&2
  exit 2
fi
case $host in
  *@*) target=$host ;;
  *) target=root@$host ;;
esac

ssh_options=()
if [ -n "$key" ]; then
  ssh_options+=(-i "$key")
fi
if [ -n "$port" ]; then
  ssh_options+=(-p "$port")
fi
ssh_command=(ssh "${ssh_options[@]}" "$target")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$deploy/main.ts" cloud-install "$domain" "$work/cloud.tgz" "$work/install.sh"
upload_command=$(node "$deploy/main.ts" cloud-upload-command)
check_command=$(node "$deploy/main.ts" cloud-check-command)
settings_command=$(node "$deploy/main.ts" cloud-settings-command)
run_command=$(node "$deploy/main.ts" run-command)
npd_command=$(node "$deploy/main.ts" npd-login-command)

if [ "$dry_run" = true ]; then
  echo "Dry run: nothing is sent to $target."
  echo
  echo "Would run: ${ssh_command[*]} '$check_command'"
  echo "If the server has no cloud settings yet, would ask for them here and send them over stdin with: ${ssh_command[*]} '$settings_command'"
  echo "Would run: ${ssh_command[*]} '$upload_command' < cloud tarball ($(wc -c < "$work/cloud.tgz") bytes)"
  echo
  echo "Would run: ${ssh_command[*]} '$run_command' <<'SCRIPT'"
  cat "$work/install.sh"
  echo "SCRIPT"
  exit 0
fi

settings_state=$("${ssh_command[@]}" "$check_command" < /dev/null)
if [ "$settings_state" = absent ]; then
  echo "The server has no cloud settings yet. Answer these questions; secrets are not shown as you type." >&2
  mapfile -t questions < <(node "$deploy/main.ts" cloud-questions)
  answers=()
  for index in "${!questions[@]}"; do
    entry=${questions[$index]}
    kind=${entry%%|*}
    question=${entry#*|}
    while true; do
      printf '%s: ' "$question" >&2
      answer=
      if [ "$kind" = secret ]; then
        if ! IFS= read -r -s answer && [ -z "$answer" ]; then
          echo >&2
          echo "install.sh: the answers ended early; nothing was sent" >&2
          exit 1
        fi
        echo >&2
      elif ! IFS= read -r answer && [ -z "$answer" ]; then
        echo >&2
        echo "install.sh: the answers ended early; nothing was sent" >&2
        exit 1
      fi
      if problem=$(printf '%s\n' "${answers[@]}" "$answer" | node "$deploy/main.ts" cloud-check-answer "$index"); then
        answers+=("$answer")
        break
      fi
      echo "$problem" >&2
    done
  done
  settings=$(printf '%s\n' "${answers[@]}" | node "$deploy/main.ts" cloud-settings "$domain")
  printf '%s\n' "$settings" | "${ssh_command[@]}" "$settings_command"
elif [ "$settings_state" != present ]; then
  echo "install.sh: could not tell whether $target already has cloud settings" >&2
  exit 1
else
  echo "The server keeps its cloud settings and signing key; only the app is updated." >&2
fi

"${ssh_command[@]}" "$upload_command" < "$work/cloud.tgz"
"${ssh_command[@]}" "$run_command" < "$work/install.sh"

echo
echo "To issue receipts, sign the cloud in to Мой налог once (it asks for the phone and the SMS code):"
echo "  ssh ${ssh_options[*]} -t $target '$npd_command'"
if [ -t 0 ] && [ -t 1 ]; then
  read -r -p "Sign in to Мой налог now? (y/n) " now || now=n
  if [ "$now" = y ]; then
    ssh "${ssh_options[@]}" -t "$target" "$npd_command"
  fi
fi
