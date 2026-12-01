#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
old=$base/releases/time-20261201/ready
ready=$base/releases/b4-20261201/ready
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(readlink "$base/current")" = "$old" ]
wait_health() {
  local name=$1
  for attempt in {1..40}; do
    if [ "$("${d[@]}" inspect "$name" --format '{{.State.Health.Status}}')" = healthy ]; then return; fi
    sleep 2
  done
  return 1
}
rollback() {
  trap - ERR
  "${d[@]}" compose -f "$old/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never backend
  wait_health basjoo-trial-backend-1
  "${d[@]}" compose -f "$old/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never web
  wait_health basjoo-trial-web-1
  if [ "$(readlink "$base/current")" = "$ready" ]; then
    ln -s "$old" "$base/rollback-b4-20261201"
    mv -Tf "$base/rollback-b4-20261201" "$base/current"
  fi
}
trap rollback ERR
"${d[@]}" compose -f "$ready/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never backend
wait_health basjoo-trial-backend-1
# Recreate the trial web after backend health so nginx resolves the new IP.
"${d[@]}" compose -f "$ready/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never web
wait_health basjoo-trial-web-1
curl -fsS http://100.116.247.49:8085/health
ln -s "$ready" "$base/current-b4-20261201"
mv -Tf "$base/current-b4-20261201" "$base/current"
trap - ERR
printf '\nB4 trial backend/web switched; old images/source retained.\n'
