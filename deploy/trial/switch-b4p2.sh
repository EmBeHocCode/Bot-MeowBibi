#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
old=$base/releases/b4-20261201/ready
ready=$base/releases/b4p2-20261201/ready
wait_health() {
  for attempt in {1..40}; do
    if [ "$("${d[@]}" inspect basjoo-trial-backend-1 --format '{{.State.Health.Status}}')" = healthy ]; then return; fi
    sleep 2
  done
  return 1
}
rollback() {
  trap - ERR
  "${d[@]}" compose -f "$old/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never backend
  wait_health
  "${d[@]}" exec basjoo-trial-web-1 nginx -s reload
  if [ "$(readlink "$base/current")" = "$ready" ]; then
    ln -s "$old" "$base/rollback-b4p2-20261201"
    mv -Tf "$base/rollback-b4p2-20261201" "$base/current"
  fi
}
if [ "${1:-apply}" = rollback ]; then rollback; exit; fi
[ "${1:-apply}" = apply ]
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(readlink "$base/current")" = "$old" ]
trap rollback ERR
"${d[@]}" compose -f "$ready/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never backend
wait_health
"${d[@]}" exec basjoo-trial-web-1 nginx -s reload
curl -fsS --retry 3 --retry-delay 1 http://100.116.247.49:8085/health
ln -s "$ready" "$base/current-b4p2-20261201"
mv -Tf "$base/current-b4p2-20261201" "$base/current"
trap - ERR
printf '\nFinal B4 backend/SDK applied; only trial nginx upstream resolution refreshed.\n'
