#!/bin/sh
# For local smoke tests. Read the first configured key without sourcing .env.
set -eu
keys=${API_KEYS:-$(sed -n 's/^API_KEYS=//p' .env)}
token=${keys%%,*}
case "$token" in
  ''|*[!a-zA-Z0-9._~-]*) echo "Set API_KEYS in .env" >&2; exit 1 ;;
esac
path=$1
shift
printf 'Authorization: Bearer %s\n' "$token" |
  curl -fsS -H @- -H 'Content-Type: application/json' "http://127.0.0.1:3000$path" "$@"
