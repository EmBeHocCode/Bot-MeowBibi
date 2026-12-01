#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
old=$base/releases/b4p2-20261201/ready
ready=$base/releases/quality-20261201/ready
wait_health() {
  for attempt in {1..45}; do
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
  curl -fsS --retry 3 --retry-delay 1 http://100.116.247.49:8085/health
  if [ "$(readlink "$base/current")" = "$ready" ]; then
    ln -s "$old" "$base/rollback-quality-20261201"
    mv -Tf "$base/rollback-quality-20261201" "$base/current"
  fi
}
if [ "${1:-}" = rollback ]; then rollback; exit; fi
[ "${1:-}" = apply ]
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(awk '/MemAvailable/{print $2}' /proc/meminfo)" -gt 524288 ]
[ "$(readlink "$base/current")" = "$old" ]
[ "$("${d[@]}" inspect basjoo-trial-backend-1 --format '{{.Image}}')" = sha256:7deea5e240751e6220f23321c06a7e7deb80a27d213bc8c3fd2ebff0feb36451 ]
trap rollback ERR
"${d[@]}" compose -f "$ready/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never backend
wait_health
"${d[@]}" exec basjoo-trial-web-1 nginx -s reload
curl -fsS --retry 3 --retry-delay 1 http://100.116.247.49:8085/health
ln -s "$ready" "$base/current-quality-20261201"
mv -Tf "$base/current-quality-20261201" "$base/current"
trap - ERR
printf '\nOnly trial backend switched; previous image/source retained.\n'
